import { execFileSync } from "node:child_process";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Stamps the release commit into index.html so anyone can see which commit is
// live (and whether it was built from uncommitted changes):
//   <meta name="build-commit" content="<sha>">  <meta name="build-tree" content="clean|dirty">
// The weekly provenance check compares these with main.
function git(args: string[]): string {
  try { return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; }
}
function buildStamp(): Plugin {
  const commit = /^[0-9a-f]{40}$/.test(git(["rev-parse", "HEAD"])) ? git(["rev-parse", "HEAD"]) : "unknown";
  const tree = commit === "unknown" ? "unknown" : git(["status", "--porcelain", "--untracked-files=no"]) ? "dirty" : "clean";
  return {
    name: "build-stamp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { name: "build-commit", content: commit }, injectTo: "head" },
      { tag: "meta", attrs: { name: "build-tree", content: tree }, injectTo: "head" }
    ]
  };
}

export default defineConfig({
  plugins: [react(), buildStamp()],
  build: {
    sourcemap: false
  }
});
