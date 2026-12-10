# Golden-path guide vendor pin

`vendor/ledgerful/golden-path.md` is the unmodified byte-for-byte copy of
[`docs/golden-path.md` at engine commit `2f2f52162fe528e09eaf94e9f4cefa9da9482875`](https://github.com/Ryan-AI-Studios/Ledgerful/blob/2f2f52162fe528e09eaf94e9f4cefa9da9482875/docs/golden-path.md).
Its Git blob is `3598680fbcda0314c7fd3b08b321e3815fda4247` and its raw SHA-256 is
`0df8c4792846450b9223ced407972f858fc0dcabd141854a8cb8a0669e997198`.
The engine test `golden_path_doc_mirrors_canonical_argv` checks the guide against
`GOLDEN_PATH_CANONICAL_STEPS`. The web check uses the vendored bytes offline and
independently checks the shell adaptations and rendered code blocks. Git
preserves the raw vendor bytes. Refresh the pin when the engine guide changes.

To refresh, select a reviewed full engine commit, ensure it exists in the engine
clone, and export the Git blob without shell text encoding conversion. From the
web repository in PowerShell, substitute the intended engine path and commit:

```powershell
python -c 'import hashlib,pathlib,subprocess; e=r"C:\dev\ledgerful"; c="<reviewed-40-character-engine-commit>"; s=c+":docs/golden-path.md"; b=subprocess.check_output(["git","-C",e,"show",s]); print("commit",c,"blob",subprocess.check_output(["git","-C",e,"rev-parse",s],text=True).strip(),"sha256",hashlib.sha256(b).hexdigest()); pathlib.Path("vendor/ledgerful/golden-path.md").write_bytes(b)'
```

Update the commit, blob and SHA-256 in this document and
`scripts/lib/golden-path-parity.mjs` from the printed evidence. Check the
engine canonical-doc test at the selected commit and review any command or shell
adaptation change; update the web arrays and explicit parity rules only when
intended. Run `node --test tests/golden-path-parity.test.mjs` and the normal
hosted web truth and build gates. Do not refresh from a mutable working tree or
treat a different line ending as identical bytes.
