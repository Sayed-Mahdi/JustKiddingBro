type Widget = {
  render: (element: HTMLElement,options: {
    sitekey:string; language:string; callback:(token:string)=>void; "error-callback":(code?:string)=>boolean; "expired-callback":()=>void;
  })=>string;
  remove:(id:string)=>void;
};
const browser=globalThis as typeof globalThis & { turnstile?:Widget };
let loader: Promise<Widget> | undefined;

function load() {
  if (browser.turnstile) return Promise.resolve(browser.turnstile);
  loader ??= new Promise<Widget>((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async=true;
    script.onload=()=>browser.turnstile ? resolve(browser.turnstile) : reject(new Error("Verification is unavailable."));
    script.onerror=()=>{script.remove(); reject(new Error("Verification is unavailable."));};
    document.head.append(script);
  }).catch(error=>{loader=undefined; throw error;});
  return loader;
}

export async function turnstileToken(sitekey: string, text: (message:string)=>string, language: string) {
  const widget=await load().catch(()=>{ throw new Error(text("Verification is unavailable.")); });
  const dialog=document.createElement("dialog");
  dialog.className="world-panel";
  dialog.setAttribute("aria-label",text("Verify you’re human"));
  const label=document.createElement("p");
  label.textContent=text("Verify you’re human to continue.");
  const field=document.createElement("div");
  const cancel=document.createElement("button");
  cancel.textContent=text("Cancel verification");
  cancel.className="plain";
  dialog.append(label,field,cancel);
  document.body.append(dialog);
  dialog.showModal();
  let id: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string>((resolve,reject)=>{
      const failed=()=>reject(new Error(text("Verification didn’t complete. Please try again.")));
      cancel.onclick=failed;
      dialog.oncancel=failed;
      timer=setTimeout(failed,120000);
      let errors=0;
      // Turnstile retries passing trouble (codes 300 and 600) by itself. Anything else is a setup or browser problem.
      const trouble=(code="")=>{if(!/^[36]00/.test(String(code)) || ++errors>=4) failed(); return true;};
      id=widget.render(field,{sitekey,language,callback:resolve,"error-callback":trouble,"expired-callback":failed});
    });
  } finally {
    clearTimeout(timer);
    if (id) widget.remove(id);
    dialog.close();
    dialog.remove();
  }
}
