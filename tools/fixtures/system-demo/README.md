# System architecture demonstration

This repository is a static scan fixture. The React and Express sources illustrate a browser HTTP request backed by an explicit deployment contract. The Dockerfile and Compose file describe supported static observations. Use the fixture by scanning this directory or running `node tools/verify-deployment.mjs` after building StackSentry.

The verifier copies the fixture to a temporary directory and changes the API container target from 8080 to 8000. It checks the finding, stored evidence, investigation context, comparison, and equivalent full and incremental results on the changed files. It restores the valid mapping and checks that the finding is removed from the comparison.
