// Test the real browser controller with synthetic Core receipts (no live service credentials).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const html = `<!doctype html><meta charset="utf-8"><main id="tuning"><div id="services-options"></div></main><div id="notice"></div>
<script type="module">
import { createServices } from "/services.js";
const desc = {id:"bof", account:"setup-bof", title:"Fixture Shared Session", description:"Shared login",
  provider:"backoffice",base_url:"https://office.example.invalid",auth_type:"backoffice_session",
  special_auth:true, fields:[{key:"username", label:"Username", secret:false},{key:"password",label:"Password",secret:true}],
  revision:"revision-2", skills:["bof","tracer"], status:"session_available",tested_skills:[]};
const wb = {id:"team", name:"Team toolbox", setup_services:[desc], skills:[],workstation_accounts:[]};
let snap = {workbenches:[wb], telegram:{}};
window.calls = [];
let expire = true;
const session = {online:true, api:async (path, body) => {
  window.calls.push({path,body});
  if (!path.endsWith("/setup/bof")) throw Error("Unexpected request "+path);
  if(body.action==="disconnect") {desc.status="not_connected";wb.skills=[];}
  else if(body.action==="grant") wb.skills.push({ref:"team/"+body.skill,access:"on"});
  else if(body.action==="revoke") wb.skills=wb.skills.filter(s=>s.ref!=="team/"+body.skill);
  else if(body.action==="test") {
    if(expire) {expire=false;desc.status="expired";desc.tested_skills=[];throw Error("Session expired. Sign in again.");}
    desc.tested_skills.push(body.skill);
  }
  else {desc.status="configured";desc.tested_skills=["bof"];}
  return {security:snap};
}};
const ui=createServices({getSession:()=>session,getSnapshot:()=>snap,setSnapshot:v=>snap=v,
  loadSnapshot:async()=>{},onSync:()=>{},onOpenWorkbenches:()=>{}});
ui.render();
</script>`;
const server = createServer(async (req,res)=>{
  try {
    if(req.url==="/") {res.setHeader("Content-Type","text/html");return res.end(html);}
    if(!["/services.js","/dom.js"].includes(req.url)) {res.statusCode=404;return res.end();}
    res.setHeader("Content-Type","text/javascript");
    res.end(await readFile(new URL(".."+req.url,import.meta.url)));
  } catch(e){res.statusCode=500;res.end(String(e));}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium",
    args:["--no-sandbox"]});
  const page=await browser.newPage();
  const errors=[];
  page.on("pageerror",e=>errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.getByRole("button",{name:"Use existing session",exact:true}).click();
  await page.getByRole("button",{name:"Allow tracer",exact:true}).click();
  await page.getByRole("button",{name:"Allow",exact:true}).click();
  await page.getByRole("button",{name:"Test tracer",exact:true}).click();
  await page.getByText(/Session expired · sign in again/).waitFor();
  await page.getByRole("button",{name:"Sign in with password",exact:true}).click();
  assert.equal(await page.locator("input[type=password]").count(),1);
  assert.equal(await page.locator("input[type=url]").count(),0);
  assert.equal(await page.locator("form input[type=checkbox]").count(),0);
  await page.getByLabel("Username").fill("pilot");
  await page.getByLabel("Password").fill("fixture-password");
  await page.getByRole("button",{name:"Connect and verify"}).click();
  await page.getByRole("button",{name:"Test tracer",exact:true}).click();
  await page.getByText("tracer · Allowed · Verified").waitFor();
  await page.getByRole("button",{name:"Revoke tracer",exact:true}).click();
  await page.getByRole("button",{name:"Allow tracer",exact:true}).waitFor();
  await page.getByRole("button",{name:"Allow bof",exact:true}).waitFor();
  await page.getByRole("button",{name:"Disconnect",exact:true}).click();
  await page.getByRole("button",{name:"Disconnect",exact:true}).last().click();
  await page.getByRole("button",{name:"Sign in with password",exact:true}).waitFor();
  const calls=await page.evaluate(()=>window.calls);
  assert.deepEqual(calls.map(c=>[c.body.action,c.body.skill]),[
    ["reuse_session",undefined],["grant","tracer"],["test","tracer"],[undefined,undefined],["test","tracer"],["revoke","tracer"],["disconnect",undefined]]);
  assert.deepEqual(calls[0].body,{revision:"revision-2",action:"reuse_session"});
  assert.equal(calls[3].body.confirm_brokers,false);
  assert.deepEqual(errors,[]);
  console.log("Web shared session flow passed (masked input and independent grants)");
} finally {
  await browser?.close();
  server.close();
}
