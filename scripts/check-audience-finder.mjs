import fs from "node:fs/promises";
import vm from "node:vm";

const html = await fs.readFile("audience-finder.html", "utf8");
const scripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)];
if (!scripts.length) throw new Error("No inline script found in audience-finder.html.");
for (let i = 0; i < scripts.length; i++) {
  new vm.Script(scripts[i][1], { filename: "audience-finder.html inline script " + (i + 1) });
}
for (const required of ["searchForm", "searchInput", "results", "savedList", "to:", "filter:replies", "limit:20"]) {
  if (!html.includes(required)) throw new Error("Audience Finder is missing required feature marker: " + required);
}
console.log("Audience Finder inline JavaScript syntax and feature markers are valid.");
