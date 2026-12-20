const click=(role,name)=>({action:'click',role,name});
const expectText=(role,name,value)=>({action:'expectText',role,name,value});
const press=value=>({action:'press',value});
const url=value=>({action:'expectURL',value});
const shown=(role,name)=>({action:'expectVisible',role,name});
const cases=[
 ['T1','architecture.html',[click('link','Apri progetto Biblioteca'),shown('heading','Biblioteca di quartiere'),click('link','Contatto del progetto'),url('/architecture.html#contatto'),expectText('status','Contatto','biblioteca@example.invalid')]],
 ['T2','photo.html',[click('link','Apri indirizzo M. Rossi, 14:00, indirizzo'),expectText('status','Indirizzo','Via del Ponte 14'),click('link','Torna ai servizi'),click('link','Apri indirizzo M. Rossi, 17:00, indirizzo'),expectText('status','Indirizzo','Piazza del Gelso 17'),click('link','Torna ai servizi'),click('link','Domani'),shown('heading','Nessun servizio previsto')]],
 ['T3','shop.html',[{action:'select',role:'combobox',name:'Colore',value:'calce'},{action:'expectDisabled',role:'button',name:'Aggiungi al carrello'},{action:'select',role:'combobox',name:'Colore',value:'ambra'},click('button','Aggiungi al carrello'),url('/shop.html#carrello'),expectText('status','Contenuto','1 × lampada ambra'),click('link','Torna al prodotto'),shown('combobox','Colore')]],
 ['T4','folio.html',[press('Tab'),{action:'expectFocus',role:'link',name:'Apri la serie Inverno'},press('Enter'),url('/folio.html#inverno'),shown('heading','Inverno'),press('Enter'),{action:'expectFocus',role:'link',name:'Apri la serie Inverno'}]],
 ['T5','catalog.html#p14',[expectText('status','Stato','SKU P14 · locale conservato'),{action:'expectValue',role:'textbox',name:'Filtro',value:'verde'},click('button','Ripristina filtro'),shown('heading','Tutte le edizioni')]]
];
export {cases};
