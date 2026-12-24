# Review a local correction

Run from the workspace root with the pinned pnpm and Node 22. The verifier creates a temporary three-service repository, imports synthetic HTTP observations and deletes its fixture afterwards. Use installed Chrome on Windows or the installed Playwright Chromium on Linux.

```powershell
pnpm install --frozen-lockfile
pnpm build
$env:STACKSENTRY_BROWSER_CHANNEL = "chrome"
node tools/verify-remediation.mjs --browser
```

With an existing local llama.cpp server serving `llama-local` on loopback port 19431, add `--live` for the runtime questions and static investigation. The automated browser smoke test and the authenticated API scenario run separately. The latter performs the live investigation. No model or service image is downloaded.

1. Open the scan's Architecture view. Select the Compose target mismatch and investigate. The browser calls host port 4321. Compose routes it to 8123, while the explicitly associated app listens on 8899. A proxy or override could explain the difference. A sampled HTTP failure cannot establish its cause.
2. Review the finding and evidence. A model can suggest a destination. Only the static listener, binding and port mapping establish eligibility. A verified patch is independently available without a model.
3. Choose **Generate correction plan**. Review every file before allowing reads. The scan recorded fingerprints, which pair a content hash with a filesystem identity. The same name can point to different bytes or even a different file with identical bytes.
4. Authorize bounded reads and choose **Generate verified diff**. The server reads the same files again and changes only the destination digits on the cited line. The minus line is removed and the plus line replaces it. A second generation must reproduce the same hunk and hashes.
5. Check the complete diff, risks and static checks. **Approve exact isolated patch** binds this review to one digest for at most 15 minutes from plan creation. Rejection ends this plan. A changed file needs a new scan. A model response grants no permission.
6. Choose **Apply in isolation and run static checks**. The app creates a private temporary copy of the listed inputs. It rechecks the original files, rebuilds static facts and compares diagnostics. Check the audit trail. Only VERIFIED means this static comparison succeeded. Runtime reachability still requires separate observation.
7. Choose **Roll back isolated copy**. Cleanup checks directory identity and every entry before deleting known files. An extra or changed file stops cleanup. After interruption reopen the same scan and transaction, inspect the named temporary directory and request rollback. Preserve unexpected work separately. If necessary, have the operator inspect and move the entire directory to a safe private location, then retry rollback to release the lease. Never recursively delete an unreviewed directory. Use the same account and temporary directory across restarts.

The original checkout remains unchanged, including dirty and untracked files. A worktree would share Git state and could trigger filters. A temporary directory avoids those operations. Neither isolates executing code from the computer, so this workflow runs only StackSentry's own static checks.
