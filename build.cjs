"use strict";
// A portable local build. Use replacer functions so JavaScript containing
// dollar signs survives bundling without String.replace substitutions.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const read = name => fs.readFileSync(path.join(__dirname, name), "utf8").replace(/\r\n?/g, "\n");
const digest = (data, encoding) => createHash("sha256").update(data).digest(encoding);

function build() {
  const hashes = [];
  const html = read("index.html")
    .replace('<link rel="stylesheet" href="style.css">', () => "<style>\n" + read("style.css") + "</style>")
    .replace(/<script src="(core|app)\.js"><\/script>/g, (_, name) => {
      const script = "\n" + read(name + ".js").replace(/<\/script/gi, "<\\/script");
      hashes.push("'sha256-" + digest(script, "base64") + "'");
      return "<script>" + script + "</script>";
    });
  if (hashes.length !== 2 || /<script\s+src=|href="style.css"/.test(html) || !html.includes("script-src 'self'"))
    throw Error("Unexpected build input");
  return html.replace("script-src 'self'", "script-src " + hashes.join(" "));
}
if (require.main === module) {
  const out = path.resolve(process.argv[2] || path.join(__dirname, "dist", "FrameWeft.html"));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const data = build();
  fs.writeFileSync(out, data);
  console.log(digest(data, "hex") + "  " + path.basename(out));
}
module.exports = build;
