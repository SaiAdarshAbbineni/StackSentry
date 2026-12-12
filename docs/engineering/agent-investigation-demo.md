# Architecture agent demonstration

## Run the offline verification

Build StackSentry and run the browser verifier with its explicit mock option.

```powershell
pnpm build
$env:STACKSENTRY_BROWSER_CHANNEL = 'chrome'
node tools/verify-demo-browser.mjs --ai
```

The verifier starts the compiled loopback server with an in-memory deterministic mock and a temporary SQLite database. It copies `system-demo`, introduces the Compose target-port mismatch, and registers and scans the fixture through the dashboard. The provider is labeled **Mock provider (test fixture)**. No external requests or target code execution occur.

In **Architecture**, select the port finding and choose **Investigate and plan a correction**. Follow the stored evidence through these questions.

1. Explain this repository's architecture.
2. How do the frontend and backend communicate?
3. Why might this application fail to communicate through its Docker configuration?
4. Which files support this diagnosis?
5. What could be affected by correcting the port?
6. Propose a correction and show its patch preview where sufficient authorized evidence exists.

The local loop records its actual requests for architecture, communication and service configuration. Each mock answer cites a row that the server sent. The correction card shows the static discrepancy, candidate change, relative evidence, risks and validation steps. The demo has no patch preview because its snapshot lacks a verified source version for a diff. The verifier continues by editing only its temporary fixture and showing the removed advisory after an incremental scan. [General demo](../demo-guide.md)

## Try an individually configured provider

Use the manual startup instructions and configure an already installed Ollama model or a permitted OpenAI-compatible endpoint. Select **Check provider connection** to verify configured model metadata before starting an investigation. Metadata availability does not guarantee compatible inference. Only use hosted inference after reviewing and approving the exact question and evidence payload. [Provider setup](development-workflow.md#optional-model-investigations)

## Boundaries

The agent can start from a question, component, communication relation or selected finding. A snapshot change can open the implicated entity or finding in its original snapshot. It cannot request another scan or compare snapshots autonomously. Use the deterministic comparison UI for that. Model interpretations and alternative explanations are hypotheses. A valid citation proves that the evidence belongs to the authorized snapshot. Review whether it actually supports the claim. [Architecture investigation](../specifications/ai-intelligence.md)
