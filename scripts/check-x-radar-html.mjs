import fs from "node:fs/promises";
import vm from "node:vm";

const html = await fs.readFile("x-radar.html", "utf8");
const scripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)];
if (!scripts.length) throw new Error("No inline script found in x-radar.html.");
for (let i = 0; i < scripts.length; i++) {
  new vm.Script(scripts[i][1], { filename: "x-radar.html inline script " + (i + 1) });
}
console.log("X Radar inline JavaScript syntax is valid.");
