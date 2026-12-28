const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto').webcrypto;
const key = 'sonaris-kv.tv-accounts.v1';
const first = {serverUrl:'https://music.test', username:'Ana', password:'fake'};
const second = {...first, username:'Bob'};

function boot(users, legacy) {
  const values = {[key]:JSON.stringify(users)};
  const nodes = {};
  const actions = [];
  let press;
  function node() {
    return {children:[],setAttribute(k,v){this[k]=v;},focus(){},appendChild(item){this.children.push(item);},
      set textContent(value){this.text=value;this.children=[];},get textContent(){return this.text;}};
  }
  const context = {
    URL, TextEncoder, crypto, document:{getElementById(id){return nodes[id] ||= node();},createElement:node},
    localStorage:{getItem:k=>values[k],setItem:(k,v)=>{values[k]=v;}},
    sessionStorage:{getItem(){},removeItem(){}},
    SonarisLoginStorage:{readPassword(){return 'fake';},clear(){actions.push('clear');}},
    SonarisListen:{useProfile(){actions.push('migrate');}},
    addEventListener(name, fn){press=fn;}
  };
  context.window=context;
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/accounts.js'),'utf8'),context);
  context.TVAccounts.init(legacy, user=>actions.push(user.username));
  return {nodes,actions,api:context.TVAccounts,users:()=>JSON.parse(values[key]),
    click(label){nodes['account-actions'].children.find(item=>item.text===label).onclick();},
    digits(s){for(const c of s) press({keyCode:c.charCodeAt(0),preventDefault(){},stopImmediatePropagation(){}});}};
}

test('Importa la sesión existente y entra sin selector solo con una cuenta sin PIN',()=>{
  const tv=boot([], {...first,password:undefined});
  assert.deepEqual(tv.actions,['migrate','clear','Ana']);
  assert.deepEqual(tv.users(),[first]);
  assert.deepEqual(boot([first]).actions,['Ana']);
  assert.deepEqual(boot([]).actions,['']);
});

test('Varios usuarios requieren selección y añadir no permite cambiar el servidor ni duplicar',()=>{
  const tv=boot([first,second]);
  assert.deepEqual(tv.actions,[]);
  tv.click('Bob');
  assert.deepEqual(tv.actions,['Bob']);
  assert.ok(tv.api.save({...first,serverUrl:'https://other.test'}));
  assert.equal(tv.api.save({...first,username:'ANA',password:'changed'}),null);
  assert.equal(tv.users().length,2);
  assert.equal(tv.users()[1].password,'fake');
});

test('Un usuario protegido pide solo el PIN, rechaza errores y conserva el bloqueo al renovar credenciales',async()=>{
  const tv=boot([first]);
  tv.api.connected(first);
  tv.nodes['accounts-open'].onclick();
  tv.click('Crear PIN');
  tv.digits('12341234');
  async function until(fn){
    for(let i=0;i<200 && !fn();i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.ok(fn());
  }
  await until(()=>tv.users()[0].pin);
  tv.api.save(first);
  const locked=boot(tv.users());
  assert.deepEqual(locked.actions,[]);
  assert.equal(locked.nodes['account-title'].text,'PIN de Ana');
  locked.digits('6666');
  await until(()=>locked.users()[0].fails===1);
  assert.deepEqual(locked.actions,[]);
  locked.digits('1234');
  await until(()=>locked.actions.length);
  assert.deepEqual(locked.actions,['Ana']);
});

test('El selector permite cambiar el avatar sin entrar ni modificar la otra cuenta',()=>{
  const tv=boot([first,second]);
  tv.click('Cambiar avatares');
  tv.click('Bob');
  tv.click('Panda');
  assert.deepEqual(tv.actions,[]);
  assert.deepEqual(tv.users(),[first,{...second,avatar:3}]);
  const locked=boot([first,{...second,pin:{salt:'test',hash:'test'}}]);
  locked.click('Cambiar avatares');
  locked.click('Bob · PIN');
  assert.equal(locked.nodes['account-title'].text,'PIN de Bob');
  assert.equal(locked.users()[1].avatar,undefined);
});
