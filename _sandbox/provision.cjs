// Windows only. Run once from a trusted Windows profile with Firebase CLI access.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  cp = require("node:child_process");
const project = "island-gully-falls-sandbox",
  app = "1:562390575252:web:b2e6bba8827d621ebd2c81";
const role = process.argv[2] === "gate" ? "gate" : "admin";
const dir = path.join(os.homedir(), ".igf-test"),
  file = path.join(dir, role + ".json");
const cli = (name) =>
  require(process.env.APPDATA + "/npm/node_modules/firebase-tools/lib/" + name);
async function main() {
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(file)) throw Error("Already provisioned");
  const cfg = JSON.parse(
    cp.execSync(
      "firebase.cmd apps:sdkconfig WEB " +
        app +
        " --project " +
        project +
        " --json",
      { encoding: "utf8" },
    ),
  ).result.sdkConfig;
  if (cfg.projectId !== project || !cfg.apiKey) throw Error("Wrong project");
  await cli("requireAuth").requireAuth({
    ...cli("auth").getGlobalDefaultAccount(),
    project,
  });
  const client = new (cli("apiv2").Client)({
    urlPrefix: "https://identitytoolkit.googleapis.com",
    apiVersion: "v1",
  });
  const password =
    require("node:crypto").randomBytes(24).toString("base64url") + "!7aA";
  const email =
    role +
    "-" +
    require("node:crypto").randomBytes(5).toString("hex") +
    "@example.invalid";
  const sealed = cp
    .execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "[Console]::ReadLine() | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString",
      ],
      { input: password + "\n", encoding: "utf8" },
    )
    .trim();
  if (!sealed) throw Error("Cannot store password");
  const r = await client.post(
    "/projects/" + project + "/accounts",
    { email, password, displayName: "IGF Sandbox " + role },
    { skipLog: { reqBody: true, resBody: true } },
  );
  if (!r.body.localId) throw Error("No UID");
  fs.writeFileSync(
    file,
    JSON.stringify({ uid: r.body.localId, email, apiKey: cfg.apiKey, sealed }),
    { flag: "wx" },
  );
  console.log("Sandbox account created");
}
main().catch((e) => {
  console.error(e.message.split("?")[0].slice(0, 220));
  process.exitCode = 1;
});
