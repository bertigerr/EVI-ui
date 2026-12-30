// Test the real browser controller with synthetic Core receipts (no live service credentials).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const html = `<!doctype html><meta charset="utf-8"><main id="tuning"><div id="services-options"></div></main><div id="notice"></div>
<script type="module">
import { createServices } from "/services.js";
const desc = {id:"jira", account:"setup-jira", title:"Fixture Jira", description:"Team tracker",
  domain:"tracker", provider:"jira_dc", base_url:"https://jira.example.invalid",
  auth_type:"bearer", fields:[{key:"token", label:"Personal access token", secret:true}],
  revision:"revision-1", skills:["tracker"], ping_skill:"tracker", status:"not_connected"};
const wb = {id:"team", name:"Team toolbox", setup_services:[desc], skills:[],
  workstation_accounts:[], has_workstation_config:false};
let snap = {workbenches:[wb], telegram:{}};
window.calls = [];
const session = {online:true, api:async (path, body) => {
  window.calls.push({path,body});
  if (path.endsWith("/setup/jira")) {
    if (body.action === "disconnect") {
      desc.status="not_connected"; wb.workstation_accounts=[];
    } else {
      desc.status="configured"; wb.has_workstation_config=true;
      wb.workstation_accounts=[{id:"setup-jira",label:"Fixture Jira",domain:"tracker",
        provider:"jira_dc",enabled:true,mode:"read_only",has_credential:true}];
      if(body.confirm_brokers) wb.skills=[{ref:"team/tracker",access:"on"}];
    }
    return {security:snap};
  }
  if(path==="skills/run") return {ok:true,json:{schema:"evi.workstation.v1",ok:true,
    items:[{account:"setup-jira",extra:{ok:true},subtitle:"Fixture reachable"}]}};
  throw Error("Unexpected request "+path);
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
  await page.getByRole("button",{name:"Connect",exact:true}).click();
  assert.equal(await page.locator("input[type=password]").count(),1);
  assert.equal(await page.locator("input[type=url]").count(),0);
  assert.match(await page.locator("form").innerText(),/https:\/\/jira.example.invalid/);
  await page.getByLabel("Personal access token").fill("fixture-secret");
  await page.getByText("Allow host/network access for: tracker").click();
  await page.getByRole("button",{name:"Connect / save credential"}).click();
  await page.getByText(/Credentials saved/).first().waitFor();
  await page.getByRole("button",{name:"Test connection"}).click();
  await page.getByText(/Fixture reachable/).first().waitFor();
  await page.getByRole("button",{name:"Disconnect",exact:true}).click();
  await page.getByRole("button",{name:"Disconnect",exact:true}).last().click();
  await page.getByRole("button",{name:"Connect",exact:true}).waitFor();
  const calls=await page.evaluate(()=>window.calls);
  assert.deepEqual(calls[0],{path:"workbenches/team/setup/jira",body:{
    revision:"revision-1",credential:{token:"fixture-secret"},confirm_brokers:true}});
  assert.equal(calls[1].body.skill,"tracker");
  assert.deepEqual(calls[1].body.args,["ping","--account","setup-jira"]);
  assert.deepEqual(calls[2].body,{revision:"revision-1",action:"disconnect"});
  assert.deepEqual(errors,[]);
  console.log("Web cartridge flow passed (masked input, exact revision, explicit consent, ping, disconnect)");
} finally {
  await browser?.close();
  server.close();
}
