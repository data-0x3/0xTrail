// Construit le site : assemble l'app en un seul fichier puis la chiffre avec le mot de passe.
// Utilisation :  node tools/build.mjs "MOT_DE_PASSE"      (ou variable d'env OXTRAIL_PASSWORD)
// Sortie : docs/index.html (page de connexion + application chiffrée). Le mot de passe n'est stocké nulle part.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { webcrypto as crypto } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pwd = process.argv[2] || process.env.OXTRAIL_PASSWORD;
if (!pwd) { console.error('Mot de passe manquant : node tools/build.mjs "motdepasse"'); process.exit(1); }
const ITER = 310000;
const rd = f => readFileSync(join(root, "src", f), "utf8");
const logo = "data:image/svg+xml;base64," + Buffer.from(rd("logo.svg")).toString("base64");
const safeScript = s => s.replace(/<\/script/gi, "<\\/script");

let app = rd("app.html")
  .split("__LOGO__").join(logo)
  .replace("/*__CSS__*/", () => rd("app.css"))
  .replace("/*__ENGINE__*/", () => safeScript(rd("engine.js")))
  .replace("/*__APP__*/", () => safeScript(rd("app.js")));

const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pwd), "PBKDF2", false, ["deriveKey"]);
const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(app)));
const b64 = u => Buffer.from(u).toString("base64");

const login = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow"><title>0xTRAIL · accès privé</title><link rel="icon" href="${logo}">
<style>
*{box-sizing:border-box}html,body{margin:0;height:100%;background:#000;color:#eee;font:15px/1.5 "Segoe UI",Inter,system-ui,sans-serif}
.wrap{min-height:100%;display:flex;align-items:center;justify-content:center;padding:24px;background:radial-gradient(circle at 50% 35%,#111 0,#000 65%)}
.box{width:100%;max-width:360px;text-align:center}
.logo{width:92px;height:92px;filter:drop-shadow(0 0 26px rgba(255,255,255,.4));animation:f 5s ease-in-out infinite}@keyframes f{50%{transform:translateY(-6px)}}
h1{letter-spacing:6px;font-size:24px;margin:18px 0 2px}.sub{color:#777;font-size:11px;letter-spacing:3px;text-transform:uppercase;margin-bottom:28px}
input[type=password]{width:100%;background:#0b0b0b;border:1px solid #333;color:#fff;border-radius:10px;padding:14px 16px;font:15px Consolas,monospace;outline:none;text-align:center;letter-spacing:2px}
input[type=password]:focus{border-color:#fff}
button{width:100%;margin-top:12px;background:#fff;color:#000;border:0;border-radius:10px;padding:13px;font-weight:700;font-size:15px;cursor:pointer}button:disabled{opacity:.5}
label{display:flex;gap:8px;align-items:center;justify-content:center;color:#888;font-size:13px;margin-top:14px;cursor:pointer}input[type=checkbox]{accent-color:#fff}
.err{color:#fff;min-height:22px;margin-top:12px;font-size:13px}.shake{animation:s .35s}@keyframes s{25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}
.foot{margin-top:40px;color:#555;font-size:11px;letter-spacing:1px}
</style></head><body><div class="wrap"><form class="box" id="f" autocomplete="off">
<img src="${logo}" class="logo" alt=""><h1>0xTRAIL</h1><div class="sub">accès privé</div>
<input type="password" id="p" placeholder="mot de passe" autofocus required>
<button id="b">Entrer</button>
<label><input type="checkbox" id="r"> Rester connecté sur cet appareil</label>
<div class="err" id="e"></div><div class="foot">developed by 0x3</div></form></div>
<script>
const P={s:"${b64(salt)}",i:"${b64(iv)}",n:${ITER},c:"${b64(ct)}"};
const u=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),b64=a=>btoa(String.fromCharCode(...new Uint8Array(a)));
async function open_(key){const pt=await crypto.subtle.decrypt({name:"AES-GCM",iv:u(P.i)},key,u(P.c));const h=new TextDecoder().decode(pt);document.open();document.write(h);document.close();}
async function derive(pw){const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(pw),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",salt:u(P.s),iterations:P.n,hash:"SHA-256"},k,{name:"AES-GCM",length:256},true,["decrypt"]);}
function stored(){try{return localStorage.getItem("0xtrail:key")||sessionStorage.getItem("0xtrail:key");}catch(e){return null;}}
(async()=>{const s=stored();if(!s)return;try{await open_(await crypto.subtle.importKey("raw",u(s),"AES-GCM",false,["decrypt"]));}catch(e){try{localStorage.removeItem("0xtrail:key");sessionStorage.removeItem("0xtrail:key");}catch(x){}}})();
document.getElementById("f").onsubmit=async ev=>{ev.preventDefault();const b=document.getElementById("b"),e=document.getElementById("e");
 if(!window.crypto||!crypto.subtle){e.textContent="Navigateur non compatible (HTTPS requis).";return;}
 b.disabled=true;b.textContent="Vérification…";e.textContent="";
 try{const key=await derive(document.getElementById("p").value);const raw=b64(await crypto.subtle.exportKey("raw",key));
  try{(document.getElementById("r").checked?localStorage:sessionStorage).setItem("0xtrail:key",raw);}catch(x){}
  await open_(key);}
 catch(err){b.disabled=false;b.textContent="Entrer";e.textContent="Mot de passe incorrect.";const f=document.getElementById("f");f.classList.remove("shake");void f.offsetWidth;f.classList.add("shake");}};
</script></body></html>`;

mkdirSync(join(root, "docs"), { recursive: true });
writeFileSync(join(root, "docs", "index.html"), login);
writeFileSync(join(root, "docs", ".nojekyll"), "");
writeFileSync(join(root, "docs", "robots.txt"), "User-agent: *\nDisallow: /\n");
writeFileSync(join(root, "docs", "_headers"), "/*\n  X-Robots-Tag: noindex, nofollow\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n");
console.log(`OK : docs/index.html (${(login.length / 1024).toFixed(0)} Ko, app chiffrée AES-256-GCM, PBKDF2 ${ITER} itérations)`);
if (process.argv.includes("--plain")) { writeFileSync(join(root, "tools", ".preview.html"), app); console.log("aperçu non chiffré : tools/.preview.html (ne pas publier)"); }
