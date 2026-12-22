// Serialised by Playwright and evaluated in the preview document. Keep it
// self-contained: it must not refer to worker-module bindings.
export async function previewReady():Promise<boolean>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const time=new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),3000);});
  const ready=async()=>{
   const fonts=document.fonts;
   const eager=Array.from(document.images).filter(image=>
    image.loading!=='lazy'&&(image.currentSrc||image.getAttribute('src')?.trim()||image.getAttribute('srcset')?.trim())
   ).slice(0,40);
   await Promise.all([fonts.ready,...eager.map(image=>Promise.resolve().then(()=>image.decode()))]);
   // FontFaceSet.ready also fulfils when a requested font failed. Only
   // check loaded/attempted faces, not declared faces never used by the page.
   return !Array.from(fonts).some(face=>face.status==='error'||face.status==='loading');
  };
  return await Promise.race([ready(),time]);
 }catch{
  return false;
 }finally{
  if(timer!==undefined)clearTimeout(timer);
 }
}
