// Workspace discovery is not a login, an inference, or proof that a model is installed.
const names=new Map([['ollama','Ollama'],['codex','Codex'],['claude','Claude Code']]);
function discovery({id,detail,available}){
  if(id==='ollama'){
    if(available===false&&detail==='PROBE_SKIPPED_STRICT_NO_NETWORK')return 'servizio non verificato in modalità senza rete';
    if(available===false&&detail==='LOCAL_SERVICE_UNAVAILABLE')return 'servizio locale non rilevato';
    if(available===true&&detail==='LOCAL_SERVICE_RECEIVED_VERSION')return 'servizio locale rilevato; modello non verificato';
  }else if(id==='codex'||id==='claude'){
    if(available===true&&detail==='CLI_PRESENT_AUTH_UNVERIFIED')return 'CLI rilevata; accesso e utilizzo non verificati';
    if(available===false&&detail==='CLI_MISSING')return 'CLI non rilevata';
  }
  return 'stato non verificato';
}

export function projectProviderFields(field,settings,rows){
  const probes=Array.isArray(rows)?rows.filter(row=>row&&typeof row.id==='string'&&row.id):[];
  // Keep the configured value visible even when discovery supplied no such row.
  const entries=probes.length?probes.slice():Array.from(names.keys(),id=>({id}));
  if(settings.provider&&!entries.some(row=>row.id===settings.provider))entries.unshift({id:settings.provider});
  const options=entries.map(row=>[row.id,(names.get(row.id)||row.id)+' · '+discovery(row)]);
  const selected=settings.provider||options[0][0];
  const motor=field('Motore','provider','select',selected,{items:options});
  const help=id=>id==='ollama'
    ? 'Per usare Ollama indica il nome di un modello già installato. Puoi salvare le impostazioni anche senza modello. Nessun download automatico.'
    : (id==='codex'||id==='claude')
      ? 'Facoltativo: se lasci vuoto, viene usata la scelta predefinita della CLI. Selezionarla non verifica l’accesso né autorizza un invio.'
      : 'Il requisito del modello non è verificato per questo motore.';
  const model=field('Modello','model','text',settings.model||'',{max:128,help:help(selected)});
  const select=motor.querySelector('select'),hint=model.querySelector('small');
  hint.setAttribute('aria-live','polite');
  select.addEventListener('change',()=>{const text=help(select.value);if(hint.textContent!==text)hint.textContent=text;});
  return [motor,model];
}
