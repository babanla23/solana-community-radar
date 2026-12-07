import fs from "node:fs/promises";
import vm from "node:vm";

const html = await fs.readFile("audience-finder.html", "utf8");
const start = html.indexOf("<script>");
const end = html.indexOf("</script>", start + 8);
if (start < 0 || end < 0 || html.indexOf("<script>", start + 8) >= 0) {
  throw new Error("Expected exactly one inline script in audience-finder.html.");
}
new vm.Script(html.slice(start + 8, end), { filename: "audience-finder.html inline script" });
for (const required of ["searchForm", "searchInput", "results", "savedList", "to:", "filter:replies", "limit:20"]) {
  if (!html.includes(required)) throw new Error("Audience Finder is missing required feature marker: " + required);
}
console.log("Audience Finder inline JavaScript syntax and feature markers are valid.");
