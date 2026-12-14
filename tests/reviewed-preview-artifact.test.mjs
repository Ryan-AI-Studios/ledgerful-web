import test from 'node:test';
import assert from 'node:assert/strict';
import { repository, repositoryApi } from '../scripts/lib/deployment-target.mjs';
import { reviewedPreviewRepositoryId as repoId, reviewedPreviewWorkflowPath as path } from '../scripts/lib/reviewed-preview-source.mjs';
import { reviewedPreviewArtifactName, resolveReviewedPreviewArtifact } from '../scripts/lib/reviewed-preview-artifact.mjs';

const base = 'a'.repeat(40), head = 'b'.repeat(40), digest='c'.repeat(64);
const workflow = () => ({path,ref:'refs/heads/main',sha:base,runId:'12345',attempt:'1'});
const source = () => ({pull:139,sha:head,ref:'refs/heads/track/0612',reviewStatusId:77});
const repo = () => ({id:repoId,full_name:repository});
const run = () => ({id:12345,run_attempt:1,event:'workflow_dispatch',path,head_branch:'main',head_sha:base,
  repository:repo(),head_repository:repo(),status:'in_progress',conclusion:null});
const job = () => ({id:333,run_id:12345,run_attempt:1,head_sha:base,name:'Build reviewed candidate',status:'completed',
  conclusion:'success',started_at:'2026-12-14T12:00:00Z',completed_at:'2026-12-14T12:03:00Z'});
const artifact = () => ({id:444,name:reviewedPreviewArtifactName(workflow(),source()),expired:false,
  url:`${repositoryApi}/actions/artifacts/444`,archive_download_url:`${repositoryApi}/actions/artifacts/444/zip`,
  digest:`sha256:${digest}`,size_in_bytes:1000,created_at:'2026-12-14T12:02:00Z',
  workflow_run:{id:12345,repository_id:repoId,head_repository_id:repoId,head_branch:'main',head_sha:base}});
function fixtures(r=run(),j=[job()],a=artifact()) {
  const calls=[];
  const fetchImpl=async (url,opts) => {
    calls.push({url,opts});
    if(url===`${repositoryApi}/actions/runs/12345`) return Response.json(r);
    if(url===`${repositoryApi}/actions/runs/12345/attempts/1`) return Response.json(r);
    if(url===`${repositoryApi}/actions/runs/12345/attempts/1/jobs?per_page=100`) return Response.json({total_count:j.length,jobs:j});
    if(url===`${repositoryApi}/actions/artifacts/444`) return Response.json(a);
    throw Error('unexpected URL');
  };
  return {calls,fetchImpl};
}
const resolve = (r,j,a) => resolveReviewedPreviewArtifact({workflow:workflow(),source:source(),artifactId:'444',token:'test-secret',fetchImpl:fixtures(r,j,a).fetchImpl});

test('exact provider records bind candidate name and produce normalized coordinates',async()=>{
  const f=fixtures();
  assert.equal(reviewedPreviewArtifactName(workflow(),source()),`reviewed-preview-${head}-r12345-1`);
  const result=await resolveReviewedPreviewArtifact({workflow:workflow(),source:source(),artifactId:'444',token:'test-secret',fetchImpl:f.fetchImpl});
  assert.deepEqual(result,{id:'444',sha256:digest,bytes:1000,producerJobId:333});
  assert.equal(f.calls.length,5); assert.ok(f.calls.every(x=>x.opts.redirect==='error' && x.opts.headers.Authorization==='Bearer test-secret'));
  assert.ok(!JSON.stringify(result).includes('test-secret'));
  assert.deepEqual(await resolve({...run(),status:'completed',conclusion:'success'},[job()],artifact()),result);
});

test('invalid identifiers and source refs refuse before any request',async()=>{
  const invalid = [
    {workflow:{...workflow(),runId:'001'}}, {workflow:{...workflow(),attempt:'0'}},
    {workflow:{...workflow(),runId:'9007199254740992'}}, {workflow:{...workflow(),ref:'refs/heads/other'}},
    {workflow:{...workflow(),path:'other.yml'}}, {workflow:{...workflow(),sha:'A'.repeat(40)}},
    {source:{...source(),sha:'x'.repeat(40)}}, {source:{...source(),sha:head+'\n'}}, {workflow:{...workflow(),sha:base+'\n'}}, {source:{...source(),pull:0}},
    {source:{...source(),reviewStatusId:0}}, {source:{...source(),ref:'refs/heads/a\nTOKEN=bad'}}, {source:{...source(),ref:'refs/heads/a\n'}},
    {source:{...source(),ref:'refs/heads/a/../b'}}, {artifactId:'0444'}, {artifactId:'1/../../x'},
  ];
  for(const patch of invalid){ let called=false; await assert.rejects(resolveReviewedPreviewArtifact({workflow:workflow(),source:source(),artifactId:'444',token:'x',...patch,fetchImpl:()=>{called=true;throw Error('called');}})); assert.equal(called,false); }
});

test('wrong workflow lane, run, attempt, head or repository refuse',async()=>{
  const changes=[{id:12346},{run_attempt:2},{event:'push'},{path:'other'},{head_branch:'other'},{head_sha:head},
    {repository:{...repo(),id:9}},{head_repository:{...repo(),id:9}},
    {status:'completed',conclusion:'failure'},{status:'in_progress',conclusion:'failure'}];
  for(const c of changes) await assert.rejects(resolve({...run(),...c},[job()],artifact()));
});

test('later retry cannot reuse an earlier successful attempt',async()=>{
  const fetchImpl=async url=>url===`${repositoryApi}/actions/runs/12345` ? Response.json({...run(),run_attempt:2}) :
    url.includes('/jobs?') ? Response.json({total_count:1,jobs:[job()]}) :
    url.includes('/artifacts/') ? Response.json(artifact()) : Response.json(run());
  await assert.rejects(resolveReviewedPreviewArtifact({workflow:workflow(),source:source(),artifactId:'444',token:'x',fetchImpl}));
});

test('retry started during provider reads is refused by final readback',async()=>{
  let latestCount=0;
  const fetchImpl=async url=>{
    if(url===`${repositoryApi}/actions/runs/12345`) return Response.json(++latestCount===1 ? run() : {...run(),run_attempt:2});
    if(url.includes('/jobs?')) return Response.json({total_count:1,jobs:[job()]});
    if(url.includes('/artifacts/')) return Response.json(artifact());
    return Response.json(run());
  };
  await assert.rejects(resolveReviewedPreviewArtifact({workflow:workflow(),source:source(),artifactId:'444',token:'x',fetchImpl}));
  assert.equal(latestCount,2);
});

test('wrong, missing, duplicate or unsuccessful producer job refuses',async()=>{
  const changes=[{id:0},{id:'333'},{run_id:9},{run_attempt:2},{head_sha:head},{name:'different'},
    {status:'in_progress',conclusion:null},{conclusion:'failure'},{started_at:'2026-12-14T12:04:00Z'}];
  for(const c of changes) await assert.rejects(resolve(run(),[{...job(),...c}],artifact()));
  await assert.rejects(resolve(run(),[job(),job()],artifact()));
  await assert.rejects(resolve(run(),[],artifact()));
});

test('wrong artifact IDs, name, route, digest, size, run or repository refuse',async()=>{
  const a=artifact();
  const changes=[{id:445},{name:'other'},{expired:true},{url:`${repositoryApi}/actions/artifacts/445`},
    {archive_download_url:'https://example.invalid/x'}, {digest:`sha256:${digest.toUpperCase()}`},{digest:`sha256:${digest}\n`},{digest:digest},
    {size_in_bytes:0},{size_in_bytes:2**30+2**20+1},
    {workflow_run:{...a.workflow_run,id:9}}, {workflow_run:{...a.workflow_run,repository_id:9}},
    {workflow_run:{...a.workflow_run,head_repository_id:9}}, {workflow_run:{...a.workflow_run,head_branch:'other'}},
    {workflow_run:{...a.workflow_run,head_sha:head}}];
  for(const c of changes) await assert.rejects(resolve(run(),[job()],{...a,...c}));
});

test('artifact timestamp must be valid and within job inclusive to the second',async()=>{
  for(const value of ['2026-12-14T11:59:59Z','2026-12-14T12:03:01Z','2026-02-30T12:00:00Z',
    '2026-12-14T12:02:00.001Z','2026-12-14T12:02:00+00:00']) {
    await assert.rejects(resolve(run(),[job()],{...artifact(),created_at:value}));
  }
  for(const value of ['2026-12-14T12:00:00Z','2026-12-14T12:03:00Z']) {
    assert.equal((await resolve(run(),[job()],{...artifact(),created_at:value})).id,'444');
  }
});

test('incomplete jobs, missing token and failed provider responses refuse',async()=>{
  const malformed=async url=>url.includes('/jobs?') ? Response.json({total_count:2,jobs:[job()]}) :
    url.includes('/artifacts/') ? Response.json(artifact()) : Response.json(run());
  await assert.rejects(resolveReviewedPreviewArtifact({workflow:workflow(),source:source(),artifactId:'444',token:'x',fetchImpl:malformed}));
  await assert.rejects(resolveReviewedPreviewArtifact({workflow:workflow(),source:source(),artifactId:'444',token:'',fetchImpl:fixtures().fetchImpl}));
  await assert.rejects(resolveReviewedPreviewArtifact({workflow:workflow(),source:source(),artifactId:'444',token:'x',fetchImpl:async()=>new Response('',{status:403})}));
});
