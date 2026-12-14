// Local operator only. Never accept raw responses, backup keys or paths over HTTP.
import {
  constants,
  openSync,
  closeSync,
  readFileSync,
  fstatSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { openIntelligence } from "@indus/engine";
import { engineKey, intelligenceRoot } from "./intelligence-routes";

function privateFile(path: string, limit: number) {
  const fd = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.uid !== process.getuid?.() ||
      (stat.mode & 0o077) !== 0 ||
      stat.size > limit
    )
      throw Error();
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

async function main() {
  const [action, workspace, path, confirmation] = process.argv.slice(2);
  if (!process.env.DATA_DIR || !path) throw Error();
  const root = resolve(process.env.DATA_DIR);
  const secret = (
    process.env.INDUS_OWNER_KEY ??
    privateFile(join(root, "encryption.key"), 256).toString()
  ).trim();
  if (!/^[0-9a-f]{64}$/i.test(secret)) throw Error();
  // Same store and key derivation as the running hub.
  const v = openIntelligence(intelligenceRoot(root), workspace, engineKey(Buffer.from(secret, "hex")));
  switch (action) {
    case "survey":
      if (confirmation !== "--attest-independent-approved") throw Error();
      await v.importSurvey(privateFile(path, 2 ** 20), {
        independentAndApproved: true,
        mode: "incremental",
      });
      return;
    case "backup": {
      const ciphertext = v.backup();
      writeFileSync(path, ciphertext, { mode: 0o600, flag: "wx", flush: true });
      v.verify(privateFile(path, 64 * 2 ** 20).toString());
      return;
    }
    case "restore": {
      if (confirmation !== "--replace-workspace") throw Error();
      const data = privateFile(path, 64 * 2 ** 20).toString();
      v.verify(data);
      v.restore(data);
      v.list();
      return;
    }
    default:
      throw Error();
  }
}
main().then(
  () => console.log("Local operation completed."),
  () => {
    console.error(
      "Local operation refused or failed. Check authorization, key, workspace and file permissions.",
    );
    process.exitCode = 1;
  },
);
