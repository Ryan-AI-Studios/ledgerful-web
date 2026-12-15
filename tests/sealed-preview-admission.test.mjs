import test from 'node:test';
import assert from 'node:assert/strict';
import { admitSealedPreview, MAX_SEALED_ZIP_BYTES, SEALED_MEMBERS } from '../scripts/sealed-preview-admission.mjs';
import { repository, repositoryApi } from '../scripts/lib/deployment-target.mjs';
import { reviewedPreviewRepositoryId as rid, reviewedPreviewWorkflowPath as path } from '../scripts/lib/reviewed-preview-source.mjs';

const base='a'.repeat(40), head='b'.repeat(40), digest='c'.repeat(64);
const workflow=()=>({path,ref:'refs/heads/main',sha:base,runId:'12345',attempt:'1'});
const source=()=>({pull:139,sha:head,ref:'refs/heads/track/0612',reviewStatusId:77});
const repo=()=>({id:rid,full_name:repository});
const run=()=>({id:12345,run_attempt:1,event:'workflow_dispatch',path,head_branch:'main',head_sha:base,
  repository:repo(),head_repository:repo(),status:'completed',conclusion:'success'});
const job=()=>({id:333,run_id:12345,run_attempt:1,head_sha:base,name:'Verify reviewed candidate package',
  status:'completed',conclusion:'success',started_at:'2026-12-14T12:00:00Z',completed_at:'2026-12-14T12:03:00Z'});
const artifact=()=>({id:444,name:`sealed-reviewed-preview-${head}-r12345-1`,expired:false,
  url:`${repositoryApi}/actions/artifacts/444`,archive_download_url:`${repositoryApi}/actions/artifacts/444/zip`,
  digest:`sha256:${digest}`,size_in_bytes:1000,created_at:'2026-12-14T12:02:00Z',
  workflow_run:{id:12345,repository_id:rid,head_repository_id:rid,head_branch:'main',head_sha:base}});
function fixture({latest=run(),attempt=run(),jobs=[job()],items=[artifact()],direct=artifact(), final=latest,
                  jobsCount=jobs.length,artifactCount=items.length}={}) {
  let latestReads=0; const calls=[];
  const fetchImpl=async (url,opts)=>{
    calls.push({url,opts});
    if(url===`${repositoryApi}/actions/runs/12345`) return Response.json(++latestReads===1?latest:final);
    if(url===`${repositoryApi}/actions/runs/12345/attempts/1`) return Response.json(attempt);
    if(url===`${repositoryApi}/actions/runs/12345/attempts/1/jobs?per_page=100`) return Response.json({total_count:jobsCount,jobs});
    if(url===`${repositoryApi}/actions/runs/12345/artifacts?per_page=100`) return Response.json({total_count:artifactCount,artifacts:items});
    if(url===`${repositoryApi}/actions/artifacts/444`) return Response.json(direct);
    throw Error('unexpected URL');
  };
  return {fetchImpl,calls};
}
const execute=(options={})=>admitSealedPreview({workflow:workflow(),source:source(),artifactId:'444',token:'secret',fetchImpl:fixture(options).fetchImpl});

test('accepts exact completed lane and binds provider metadata',async()=>{
  const f=fixture(); const got=await admitSealedPreview({workflow:workflow(),source:source(),artifactId:'444',token:'secret',fetchImpl:f.fetchImpl});
  assert.deepEqual(got,{id:'444',name:`sealed-reviewed-preview-${head}-r12345-1`,sha256:digest,bytes:1000,sealerJobId:333,runId:'12345',attempt:'1'});
  assert.equal(f.calls.length,6);assert.ok(f.calls.every(x=>x.opts.redirect==='error'&&x.opts.headers.Authorization==='Bearer secret'));
  assert.deepEqual(SEALED_MEMBERS,['site.tgz','reviewed-preview-seal.json']);
});
test('caller mutations during provider reads cannot rebind proved identity',async()=>{
  const originalWorkflow=workflow(), originalSource=source(), f=fixture();
  let mutated=false;
  const fetchImpl=(url,opts)=>{
    if(!mutated){
      mutated=true;
      Object.assign(originalWorkflow,{path:'changed',ref:'refs/heads/changed',sha:'f'.repeat(40),runId:'999',attempt:'2'});
      Object.assign(originalSource,{pull:9,sha:'e'.repeat(40),ref:'refs/heads/changed',reviewStatusId:10});
    }
    return f.fetchImpl(url,opts);
  };
  const got=await admitSealedPreview({workflow:originalWorkflow,source:originalSource,artifactId:'444',token:'secret',fetchImpl});
  assert.deepEqual(got,{id:'444',name:`sealed-reviewed-preview-${head}-r12345-1`,sha256:digest,bytes:1000,sealerJobId:333,runId:'12345',attempt:'1'});
  assert.ok(f.calls.every(c=>!c.url.includes('/999')&&!c.url.includes('/attempts/2')));
});

test('untrusted expected inputs are rejected before fetch',async()=>{
  for(const patch of [{workflow:{...workflow(),ref:'refs/heads/topic'}},{workflow:{...workflow(),runId:'01'}},
    {workflow:{...workflow(),sha:'A'.repeat(40)}},{source:{...source(),sha:'bad'}},
    {source:{...source(),ref:'refs/heads/../escape'}},{artifactId:'0444'}]){
    let called=false;await assert.rejects(admitSealedPreview({workflow:workflow(),source:source(),artifactId:'444',token:'x',...patch,fetchImpl:()=>{called=true;throw Error();}}));assert.equal(called,false);
  }
});
test('rejects stale or unfinished runs, wrong provenance and retry race',async()=>{
  for(const c of [{run_attempt:2},{status:'in_progress',conclusion:null},{conclusion:'failure'},
    {head_branch:'topic'},{head_sha:head},{event:'push'},{path:'other'}, {repository:{...repo(),id:7}},
    {head_repository:{...repo(),full_name:'other/repo'}}]){
    await assert.rejects(execute({latest:{...run(),...c}}));
    await assert.rejects(execute({attempt:{...run(),...c}}));
  }
  await assert.rejects(execute({final:{...run(),run_attempt:2}}));
});
test('requires unique complete successful job and complete listing',async()=>{
  for(const c of [{id:0},{id:'333'},{run_id:4},{run_attempt:2},{head_sha:head},{status:'in_progress',conclusion:null},
    {conclusion:'failure'},{name:'other'},{started_at:'2026-12-14T12:04:00Z'}])
    await assert.rejects(execute({jobs:[{...job(),...c}]}));
  await assert.rejects(execute({jobs:[]}));await assert.rejects(execute({jobs:[job(),job()]}));
  await assert.rejects(execute({jobsCount:2}));await assert.rejects(execute({jobsCount:101}));
});
test('requires exactly one matching sealed artifact and complete list',async()=>{
  await assert.rejects(execute({items:[]}));await assert.rejects(execute({items:[artifact(),artifact()]}));
  await assert.rejects(execute({items:[{...artifact(),name:'wrong'}]}));await assert.rejects(execute({artifactCount:2}));
  await assert.rejects(execute({items:[{...artifact(),id:445}]}));
});
test('rejects bad artifact metadata and list/detail disagreements',async()=>{
  for(const c of [{id:445},{name:'wrong'},{expired:true},{url:'https://example.invalid'},
    {archive_download_url:'https://example.invalid'}, {digest:'x'.repeat(71)}, {digest:`sha256:${digest.toUpperCase()}`},
    {digest:`sha256:${digest}\n`}, {size_in_bytes:0},{size_in_bytes:MAX_SEALED_ZIP_BYTES+1},
    {workflow_run:{...artifact().workflow_run,id:2}}, {workflow_run:{...artifact().workflow_run,repository_id:2}},
    {workflow_run:{...artifact().workflow_run,head_repository_id:2}},{workflow_run:{...artifact().workflow_run,head_branch:'bad'}},
    {workflow_run:{...artifact().workflow_run,head_sha:head}}])
    await assert.rejects(execute({direct:{...artifact(),...c}}));
  await assert.rejects(execute({items:[{...artifact(),digest:`sha256:${'d'.repeat(64)}`}]}));
});
test('validates inclusive timestamp window and syntax',async()=>{
  for(const t of ['2026-12-14T11:59:59Z','2026-12-14T12:03:01Z','2026-02-30T12:00:00Z','2026-12-14T12:02:00.001Z']){
    const a={...artifact(),created_at:t};await assert.rejects(execute({items:[a],direct:a}));
  }
  for(const t of ['2026-12-14T12:00:00Z','2026-12-14T12:03:00Z']){
    const a={...artifact(),created_at:t};assert.equal((await execute({items:[a],direct:a})).id,'444');
  }
});
test('missing token and provider error refuse',async()=>{
  await assert.rejects(admitSealedPreview({workflow:workflow(),source:source(),artifactId:'444',token:'',fetchImpl:fixture().fetchImpl}));
  await assert.rejects(admitSealedPreview({workflow:workflow(),source:source(),artifactId:'444',token:'x',fetchImpl:async()=>new Response('',{status:403})}));
});
