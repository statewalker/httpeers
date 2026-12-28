/**
 * The two scenarios, played by real browsers: a computer and a phone for the
 * photo, and Anna, Ben and Carol for the album.
 *
 * Each person has a browser profile of their own, as they would in life, so
 * nothing passes between them but what the pages send. Every guest arrives by
 * the link that the page shows.
 *
 *   node scripts/scenario-smoke.mjs            # both, over the live relay
 *   node scripts/scenario-smoke.mjs album      # one of them
 *
 * `JOIN_SMOKE_RELAY_DOC=<file>` uses a relay on this machine (see join-smoke),
 * and `SCENARIO_SHOTS=<dir>` keeps a picture of every step.
 */

import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { solidPng } from "./lib/png.mjs";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};
const PHONE = { width: 360, height: 740 };
const COMPUTER = { width: 1100, height: 850 };
const relayDoc = process.env.JOIN_SMOKE_RELAY_DOC;
const shots = process.env.SCENARIO_SHOTS;
if (shots != null) await mkdir(shots, { recursive: true });

const servers = [];
async function serve(page) {
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://x");
    try {
      const body = await readFile(join(dist, page, pathname === "/" ? "index.html" : pathname));
      res.writeHead(200, {
        "content-type": TYPES[extname(pathname) || ".html"] ?? "application/octet-stream",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  await new Promise((resolve) => server.listen(0, resolve));
  servers.push(server);
  return `http://localhost:${server.address().port}/`;
}

const browser = await chromium.launch();
const errors = [];

async function person(name, { viewport = COMPUTER, colorScheme = "light" } = {}) {
  const context = await browser.newContext({ viewport, colorScheme });
  if (relayDoc != null) {
    const body = await readFile(relayDoc, "utf8");
    await context.route("https://relay.httpeers.net/.well-known/httpeers-relay.json", (route) =>
      route.fulfill({ contentType: "application/json", body }),
    );
  }
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
  return page;
}

function check(what, holds) {
  if (!holds) throw new Error(`FAILED: ${what}`);
  console.log(`  ok  ${what}`);
}

async function look(page, name) {
  const fits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  check(`${name}: nothing is wider than the page`, fits);
  // A build that loses its stylesheet still works, and looks like 1994.
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  if (!font.includes("Inter")) throw new Error(`${name}: the page has no styles`);
  if (shots != null) await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
}

/** Every picture inside `region` has been decoded, not merely requested. */
const decoded = (page, region, count) =>
  page.waitForFunction(
    ([label, n]) => {
      const images = [...document.querySelectorAll(`section[aria-label="${label}"] img`)];
      return images.length === n && images.every((img) => img.naturalWidth > 0);
    },
    [region, count],
  );

const picture = (name, rgb) => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.from(solidPng(640, 480, rgb)),
});

const linkOn = (page) =>
  page.getByRole("link", { name: /in a new window/ }).getAttribute("href", { timeout: 60_000 });

async function photo() {
  console.log("photo");
  const url = await serve("photo");
  const computer = await person("computer");
  await computer.goto(url);
  const link = await linkOn(computer);
  check("the link opens the guest's own address", link.startsWith("http://127.0.0.1:"));
  await look(computer, "photo-1-computer-waiting");

  const phone = await person("phone", { viewport: PHONE });
  await phone.goto(link);
  // Chosen before the phone is connected, on purpose: it has to wait, not get lost.
  await phone.getByLabel("Photo to send").setInputFiles(picture("tree.png", [40, 130, 90]));
  await phone.getByText("It's on your computer").waitFor();
  check("a photo chosen while connecting is sent", true);
  await decoded(computer, "Received photos", 1);
  check("the computer shows it", true);
  check("the used invitation left the address", !phone.url().includes("join="));
  await look(phone, "photo-2-phone-sent");
  await computer.getByText("How it worked").click();
  await look(computer, "photo-3-computer-received");

  const late = await person("late phone", { viewport: PHONE, colorScheme: "dark" });
  await late.goto(link);
  await late.getByText("This invitation doesn't work").waitFor();
  check("the same link does not let a second phone in", true);
  await look(late, "photo-4-used-link");

  await computer.getByRole("button", { name: "Connect another phone" }).click();
  await computer.waitForFunction(
    (old) =>
      [...document.querySelectorAll("a")].some(
        (a) => /in a new window/.test(a.textContent) && a.href !== old,
      ),
    link,
  );
  await late.goto(await linkOn(computer));
  await late.getByText("Connected to your computer").waitFor();
  check("a fresh link opened in the same tab does", true);

  await phone.reload();
  await phone.getByText("Connected to your computer").waitFor();
  check("a phone that reloads is let back in without a link", true);

  const twin = await computer.context().newPage();
  await twin.goto(url);
  await twin.getByText("This demo is open in another tab").waitFor();
  check("a second tab says the first one has it", true);

  await computer.close();
  await twin.close();
  await phone.getByLabel("Photo to send").setInputFiles(picture("late.png", [200, 60, 60]));
  await phone
    .getByText(/Not sent\.|Could not reach|Waiting for your computer/)
    .first()
    .waitFor({ timeout: 120_000 });
  check(
    "with the computer gone, the phone says so",
    !(await phone.getByText("Connected to your computer").isVisible()),
  );
  await look(phone, "photo-5-computer-gone");
}

async function album() {
  console.log("album");
  const anna = await person("Anna");
  const url = await serve("album");
  await anna.goto(url);
  await look(anna, "album-1-start");
  await anna.getByLabel("Your name").fill("Anna");
  await anna.getByLabel("Album").fill("Lisbon 2026");
  await anna.getByRole("button", { name: "Open the album" }).click();
  await anna
    .getByLabel("Photos to add")
    .and(anna.locator(":enabled"))
    .waitFor({ state: "attached" });
  await anna
    .getByLabel("Photos to add")
    .setInputFiles([picture("tram.png", [230, 180, 40]), picture("river.png", [50, 110, 190])]);
  await decoded(anna, "Your photos", 2);
  check("Anna sees her own photos", true);

  /** Anybody in the album makes a link; `shot` keeps a picture of it. */
  const linkFrom = async (inviter, shot) => {
    await inviter.getByRole("button", { name: "Invite someone" }).click();
    const link = await inviter.getByLabel("Invitation link").inputValue();
    if (shot != null) await look(inviter, shot);
    return link;
  };
  const join = async (page, inviter, from, name) => {
    await page.getByText(`${from} invited you to “Lisbon 2026”`).waitFor();
    if (name === "Ben") await look(page, "album-3-invited");
    await page.getByLabel("Your name").fill(name);
    await page.getByRole("button", { name: "Join the album" }).click();
    await inviter.getByText("This link has been used").waitFor();
    await inviter.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Invite someone" }).waitFor();
  };

  const forBen = await linkFrom(anna, "album-2-invite");
  check("the invitation opens the same address", new URL(forBen).origin === new URL(url).origin);
  const ben = await person("Ben", { viewport: PHONE });
  await ben.goto(forBen);
  await join(ben, anna, "Anna", "Ben");
  await decoded(ben, "Anna's photos", 2);
  check("Ben sees Anna's photos", true);
  await ben.getByLabel("Photos to add").setInputFiles(picture("cat.png", [120, 70, 150]));
  await decoded(anna, "Ben's photos", 1);
  check("Anna sees Ben's", true);

  // Carol has an album of her own at this address already.
  const carol = await person("Carol", { colorScheme: "dark" });
  await carol.goto(url);
  await carol.getByLabel("Your name").fill("Carol");
  await carol.getByLabel("Album").fill("Garden");
  await carol.getByRole("button", { name: "Open the album" }).click();
  await carol
    .getByLabel("Photos to add")
    .and(carol.locator(":enabled"))
    .waitFor({ state: "attached" });
  await carol.getByLabel("Photos to add").setInputFiles(picture("private.png", [200, 40, 40]));
  await decoded(carol, "Your photos", 1);
  await carol.reload();
  await decoded(carol, "Your photos", 1);
  check("a reload opens the same album again", true);

  await carol.goto(await linkFrom(ben, "album-4-ben-invites"));
  await join(carol, ben, "Ben", "Carol");
  await decoded(carol, "Ben's photos", 1);
  await decoded(carol, "Anna's photos", 2);
  check("Ben invites Carol: she sees everybody's photos", true);
  await anna.getByLabel("Carol's photos").waitFor();
  check(
    "a photo from Carol's own album is not shown in this one",
    (await anna.getByLabel("Carol's photos").locator("img").count()) === 0,
  );
  await look(carol, "album-5-carol-dark");

  const benAt = ben.url();
  await ben.goto("about:blank");
  await anna.getByText("is offline").waitFor({ timeout: 120_000 });
  check("Ben closes the page: his photos stay, greyed", true);
  await look(anna, "album-6-ben-offline");

  await ben.goto(benAt);
  await anna.getByText("is offline").waitFor({ state: "detached", timeout: 120_000 });
  await decoded(ben, "Your photos", 1);
  check("Ben comes back without a link, with his photo", true);

  check(
    "nobody can remove whoever started it",
    (await carol.getByRole("button", { name: "Remove Anna" }).count()) === 0,
  );
  await carol.getByRole("button", { name: "Remove Ben" }).click();
  await carol.getByRole("alertdialog").getByRole("button", { name: "Remove Ben" }).click();
  await carol.getByLabel("Ben's photos").waitFor({ state: "detached", timeout: 120_000 });
  await anna.getByLabel("Ben's photos").waitFor({ state: "detached", timeout: 120_000 });
  check("Carol removes Ben: he leaves everybody's album", true);
  await ben.getByText("You no longer have access").waitFor({ timeout: 120_000 });
  check("and his page says so", true);
  await look(ben, "album-7-ben-removed");

  await ben.goto(await linkFrom(anna));
  await join(ben, anna, "Anna", "Ben");
  await decoded(ben, "Anna's photos", 2);
  check("a new invitation lets him back in", true);

  await carol.getByRole("button", { name: "Leave this album" }).click();
  await carol.getByRole("alertdialog").getByRole("button", { name: "Leave" }).click();
  await carol.getByRole("heading", { name: "Garden" }).waitFor();
  await decoded(carol, "Your photos", 1);
  await anna.getByLabel("Carol's photos").waitFor({ state: "detached", timeout: 120_000 });
  check("Carol leaves, and is back in her own album", true);

  await anna.getByRole("button", { name: "Invite someone" }).click();
  const second = await anna.context().newPage();
  second.on("pageerror", (e) => errors.push(`Anna's second window: ${e.message}`));
  await second.goto(await linkOn(anna));
  await join(second, anna, "Anna", "Dan");
  await decoded(second, "Anna's photos", 2);
  check("alone, Anna plays the next person in a second window", true);

  const own = await linkFrom(anna);
  await second.goto(own);
  await second.getByText("Your album is open in another tab").waitFor();
  check("her own link, opened by herself, points back to her album", true);

  await anna.close();
  await ben.getByRole("button", { name: "Invite someone" }).click();
  await ben.getByText("No link just now").waitFor({ timeout: 60_000 });
  check("with Anna gone, Ben is told why he can't invite", true);
  await look(ben, "album-8-anna-gone");
}

const wanted = process.argv.slice(2);
let failed = false;
for (const [name, play] of Object.entries({ photo, album })) {
  if (wanted.length > 0 && !wanted.includes(name)) continue;
  try {
    await play();
  } catch (err) {
    failed = true;
    console.error(`  ${err.message}`);
    if (shots != null) {
      let i = 0;
      for (const context of browser.contexts())
        for (const page of context.pages())
          await page.screenshot({ path: join(shots, `failed-${name}-${i++}.png`) }).catch(() => {});
    }
  }
  for (const context of browser.contexts()) await context.close();
}
for (const error of errors) console.error(`  page error  ${error}`);
await browser.close();
for (const server of servers) server.close();
console.log(failed || errors.length > 0 ? "FAILED" : "PASSED");
process.exit(failed || errors.length > 0 ? 1 : 0);
