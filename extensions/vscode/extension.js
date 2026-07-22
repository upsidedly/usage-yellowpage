"use strict";

/* eslint-disable @typescript-eslint/no-require-imports -- VS Code loads this plain-JS entry as CommonJS. */

const vscode = require("vscode");
const { createSearchUrl, normalizeBaseUrl } = require("./url");

const CONFIGURATION_SECTION = "usageYellowpage";
const BASE_URL_SETTING = "baseUrl";

function selectedText() {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) return "";
  return editor.document.getText(editor.selection).trim();
}

async function configuredBaseUrl() {
  const configuration = vscode.workspace.getConfiguration(CONFIGURATION_SECTION);
  const currentValue = configuration.get(BASE_URL_SETTING, "");

  try {
    return normalizeBaseUrl(currentValue).toString();
  } catch {
    const enteredValue = await vscode.window.showInputBox({
      title: "Usage Yellowpage site URL",
      prompt: "Enter the deployed or local site URL, including any subpath.",
      placeHolder: "https://your-site.example/usage-yellowpage",
      ignoreFocusOut: true,
      validateInput(value) {
        try {
          normalizeBaseUrl(value);
          return undefined;
        } catch (error) {
          return error instanceof Error ? error.message : "Enter a valid site URL.";
        }
      },
    });

    if (!enteredValue) return null;
    const normalized = normalizeBaseUrl(enteredValue).toString();
    await configuration.update(BASE_URL_SETTING, normalized, vscode.ConfigurationTarget.Global);
    return normalized;
  }
}

async function openSearch(query) {
  const baseUrl = await configuredBaseUrl();
  if (!baseUrl) return;

  try {
    const url = createSearchUrl(baseUrl, query);
    const opened = await vscode.env.openExternal(vscode.Uri.parse(url));
    if (!opened) {
      await vscode.window.showErrorMessage("Visual Studio Code could not open the search URL.");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "The search URL could not be created.";
    await vscode.window.showErrorMessage(message);
  }
}

async function search() {
  const query = await vscode.window.showInputBox({
    title: "Search Usage Yellowpage",
    prompt: "Enter an API name or task.",
    value: selectedText(),
    ignoreFocusOut: true,
    validateInput(value) {
      return value.trim() ? undefined : "Enter an API name or task.";
    },
  });

  if (query) await openSearch(query);
}

async function searchSelection() {
  const query = selectedText();
  if (!query) {
    await vscode.window.showInformationMessage("Select an API name or task first.");
    return;
  }

  await openSearch(query);
}

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand("usageYellowpage.search", search),
    vscode.commands.registerCommand("usageYellowpage.searchSelection", searchSelection),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
