# Architecture agent demonstration

## Launch the placement demo

Use the [fixture preparation and startup procedure](../demo-guide.md#prepare-and-start) to prepare a broken copy of `system-demo`. After building once, start the same copy from PowerShell with `-UseExistingBuild`. For live AI, configure an authorized provider and add `-EnableAI` to the launcher. Paste the private local session token into the browser after starting the server.

```powershell
.\tools\start-local.ps1 @launch -UseExistingBuild -EnableAI
```

### Configure a live provider

For Ollama, use an installed model that can return JSON in chat. Start the daemon with cloud features disabled. Quit an existing Ollama tray instance first if you need to restart it with these settings. Install Ollama separately if needed and choose any model download explicitly. [Windows setup](https://docs.ollama.com/windows) · [Ollama local-only mode](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)

```powershell
# PowerShell window 1
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_HOST = '127.0.0.1:11434'
ollama serve

# PowerShell window 2, from the StackSentry checkout
ollama list
(Invoke-RestMethod 'http://127.0.0.1:11434/api/tags').models | Select-Object name
$env:STACKSENTRY_AI_PROVIDER = 'ollama'
$env:STACKSENTRY_AI_ENDPOINT = 'http://127.0.0.1:11434/api/chat'
$env:STACKSENTRY_AI_MODEL = Read-Host 'Exact installed model tag'
```

The Ollama adapter accepts literal loopback only and uses no API credential. For a hosted alternative, use a trusted HTTPS Chat Completions endpoint and an authorized model that supports JSON mode and `max_completion_tokens`. Supply its bearer credential in the launch environment, or enter it through the masked PowerShell prompt below. Build first, then start with `-UseExistingBuild`. Review the exact disclosure in the dashboard before each hosted request. Obtain authorization for any charges separately. [Chat Completions API](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)

```powershell
$env:STACKSENTRY_AI_PROVIDER = 'openai-compatible'
$env:STACKSENTRY_AI_EXTERNAL = '1'
$env:STACKSENTRY_AI_ENDPOINT = Read-Host 'HTTPS endpoint ending in /chat/completions'
$env:STACKSENTRY_AI_MODEL = Read-Host 'Exact authorized model ID'
$key = Read-Host 'Provider API key' -AsSecureString
$buffer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($key)
try {
  $env:STACKSENTRY_AI_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($buffer)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($buffer)
  $key.Dispose()
}
try {
  .\tools\start-local.ps1 @launch -UseExistingBuild -EnableAI
} finally {
  Remove-Item Env:STACKSENTRY_AI_API_KEY -ErrorAction SilentlyContinue
}
```

The optional `STACKSENTRY_AI_CONTEXT_BYTES` limit accepts 1,024 to 32,000 bytes and defaults to 12,000. **Check provider connection** checks the configured model's metadata. It does not send an inference prompt. A hosted gateway can support chat while omitting the metadata route. Ollama and hosted adapters use a 30-second limit per chat request and the server limits the complete investigation to 90 seconds. Select **Cancel investigation** to stop an in-flight StackSentry request. Upstream cancellation depends on the provider.

## Local GGUF inference

A local llama.cpp server can serve an existing compatible GGUF without a download. This example uses the installed Windows backend and one specific model. Adjust both paths to trusted local files on another machine. Keep the server bound to loopback. Use a dedicated non-forwarding runtime. Start this in a separate PowerShell window.

```powershell
$exe = "$env:USERPROFILE\.lmstudio\extensions\backends\llama.cpp-win-x86_64-vulkan-avx2-2.62.1\llama-server.exe"
$model = "$env:USERPROFILE\.lmstudio\models\bartowski\Meta-Llama-3.1-8B-Instruct-GGUF\Meta-Llama-3.1-8B-Instruct-Q4_K_S.gguf"
& $exe -m $model --host 127.0.0.1 --port 19431 -ngl 13 -c 4096 -np 1 -a llama-local --log-disable
```

In the project shell set the following values and use the same launcher with `-EnableAI`. Select the provider and model at process startup. The server reads one configuration per process. A model list match checks availability. A successful structured answer exercises actual capability.

```powershell
$env:STACKSENTRY_AI_PROVIDER = 'llama.cpp'
$env:STACKSENTRY_AI_ENDPOINT = 'http://127.0.0.1:19431/v1/chat/completions'
$env:STACKSENTRY_AI_MODEL = 'llama-local'
$env:STACKSENTRY_BROWSER_CHANNEL = 'chrome'
$env:STACKSENTRY_DEMO_SCREENSHOTS = (Join-Path $PWD 'tmp/ss-production-live')
pnpm.cmd build
node tools/verify-demo-browser.mjs --live-llama
```

This test creates its own temporary server. The thirteen static cases include a follow-up, missing runtime evidence, an invented reference and an instruction in a synthetic file. The verifier uses ordinary questions. StackSentry routes llama.cpp requests by intent. Run the same command with --runtime-live instead for just the synthetic runtime investigation and non-AI demo checks. The full llama.cpp run includes runtime evidence before static questions. Review the returned claims even when the checks match. The local adapter uses bounded SSE with a 60-second call deadline. Hosted requests still need exact approval. Stop the server with Ctrl+C when finished.

## Run the offline verification

Build StackSentry and run the browser verifier with its explicit mock option.

```powershell
pnpm build
$env:STACKSENTRY_BROWSER_CHANNEL = 'chrome'
$env:STACKSENTRY_DEMO_SCREENSHOTS = (Join-Path $PWD 'tmp/ai-demo')
node tools/verify-demo-browser.mjs --ai
```

The verifier starts the compiled loopback server with an in-memory deterministic mock and a temporary SQLite database. It copies `system-demo`, introduces the Compose target-port mismatch, and registers and scans the fixture through the dashboard. The provider is labeled **Mock provider (test fixture)**. No external requests or target code execution occur.

In **Architecture**, select the port finding and choose **Investigate and plan a correction**. Follow the stored evidence through these questions.

1. Explain this repository's architecture.
2. Explain the declared communication direction between frontend and backend services using their handles.
3. Give a hypothesis for the Docker port advisory and an alternative explanation. Cite the observed port mapping.
4. Cite the finding that links the deployment configuration to the application listener so I can inspect the supporting files locally.
5. What could be affected by correcting the port?
6. Propose a correction, describe its risks and explain how to validate it.

The local loop records its actual requests for architecture, communication and service configuration. Each mock answer cites a row that the server sent. The correction card shows the static discrepancy, candidate change, relative evidence, risks and validation steps. The demo has no patch preview because its snapshot lacks a verified source version for a diff. The verifier continues by editing only its temporary fixture and showing the removed advisory after an incremental scan. [General demo](../demo-guide.md)

## Verify genuine Ollama inference

After the build, run the command below with the local Ollama settings above. It creates its own temporary fixture and starts the compiled StackSentry API on an available loopback port. It checks metadata and makes real inference requests through the configured daemon. It records per-question latency from submission to terminal browser response, citation locations and actual tool activity. Review the displayed claims against the static evidence. The verifier checks cited answers, allows abstention on runtime proof and unavailable references, and requires at least one completed model-requested tool. It reports unresolved cases with a failing exit code and has no mock fallback. Use the manual dashboard workflow for hosted providers so the owner can approve each exact disclosure.

```powershell
$env:STACKSENTRY_BROWSER_CHANNEL = 'chrome'
$env:STACKSENTRY_DEMO_SCREENSHOTS = (Join-Path $PWD 'tmp/ai-demo-live')
node tools/verify-demo-browser.mjs --live-ollama
```

For a manual run, record the provider and model, elapsed time, final state, actual tools and citation locations for each question. While a separate question is running, cancel it and verify the cancellation state. Record any actual provider rejection or timeout separately from the automated tests that simulate those conditions.

## Boundaries

The agent can start from a question, component, communication relation or selected finding. A snapshot change can open the implicated entity or finding in its original snapshot. Choose **Investigate both snapshots** to include change counts for an explicitly selected pair. Model interpretations and alternative explanations are hypotheses. A valid citation proves that the evidence belongs to the authorized snapshot. Review whether it actually supports the claim. StackSentry builds the structured correction from the supported static finding and its evidence. The model's explanation appears separately. [Architecture investigation](../specifications/ai-intelligence.md)
