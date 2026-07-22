# Usage Yellowpage for Visual Studio Code

This extension opens shareable Usage Yellowpage search URLs from Visual Studio Code.

## Commands

- **Usage Yellowpage: Search** prompts for an API name or task. The current editor selection is used as the initial value.
- **Usage Yellowpage: Search Selected Text** searches the current editor selection. It is also available in the editor context menu when text is selected.

The first command run asks for the public or local Usage Yellowpage URL and saves it in `usageYellowpage.baseUrl`. Include the complete deployment subpath when the site is not hosted at the domain root.

Examples:

```text
https://docs.example.com
https://example.github.io/usage-yellowpage
http://localhost:3000
```

## Verify

From the repository root:

```bash
bun extensions/vscode/verify.mjs
```

Replace the placeholder Marketplace publisher ID and add the public repository URL in `package.json` before publishing the extension.
