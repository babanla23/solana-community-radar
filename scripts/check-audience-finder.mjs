import fs from "node:fs/promises";
import vm from "node:vm";

const html = await fs.readFile("audience-finder.html", "utf8");
const scripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)];
if (scripts.length !== 1) throw new Error("Expected exactly one inline script in audience-finder.html.");
new vm.Script(scripts[0][1], { filename: "audience-finder.html inline script" });
for (const required of ["searchForm", "searchInput", "results", "savedList", "to:", "filter:replies", "limit:40"]) {
  if (!html.includes(required)) throw new Error("Audience Finder is missing required feature marker: " + required);
}
console.log("Audience Finder inline JavaScript syntax and feature markers are valid.");
