// Is the built installer signed with the key the app trusts?
//   node scripts/check-signature.mjs <tauri.conf.json> <latest.json> <setup.exe>
import crypto from "node:crypto";
import fs from "node:fs";
const [conf, latest, exe] = process.argv.slice(2);
const json = (p) => JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
const line = (b) => Buffer.from(Buffer.from(b, "base64").toString().split("\n")[1], "base64");
const pub = line(json(conf).plugins.updater.pubkey), sig = line(json(latest).platforms["windows-x86_64"].signature);
const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), pub.subarray(10)]), format: "der", type: "spki" });
const file = fs.readFileSync(exe);
const data = sig.subarray(0, 2).toString() === "ED" ? crypto.createHash("blake2b512").update(file).digest() : file;
const ok = pub.subarray(2, 10).equals(sig.subarray(2, 10)) && crypto.verify(null, data, key, sig.subarray(10));
console.log(ok ? "signature valid" : "signature NOT valid");
process.exit(ok ? 0 : 1);
