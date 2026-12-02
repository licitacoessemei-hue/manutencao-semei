// Conexão do app com o Firebase (login e banco de dados).
// Não é preciso mexer neste arquivo: os dados do seu projeto ficam em config.js.
const V = '10.12.2';
const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
const A = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
const F = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);

const C = window.APP_CONFIG || {};
const tela = document.getElementById('login');
const $l = s => tela.querySelector(s);
const ADMIN = String(C.adminEmail || '').trim().toLowerCase();

function mostrar(html) { tela.hidden = false; $l('.lbody').innerHTML = html; }
function msg(t, erro) { const m = $l('.lmsg'); if (m) { m.textContent = t; m.className = 'lmsg' + (erro ? ' erro' : ''); } }

if (!C.firebase || !C.firebase.apiKey || /COLE|AQUI/i.test(C.firebase.apiKey) || !ADMIN || ADMIN.includes('seu-email')) {
  mostrar('<p class="lmsg erro">O app ainda não foi configurado. Preencha o arquivo <b>config.js</b> com os dados do Firebase e o e-mail da administradora (veja o passo a passo).</p>');
  throw new Error('config.js não preenchido');
}

const app = initializeApp(C.firebase);
const auth = A.getAuth(app);
let fs;
try {
  fs = F.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
} catch (e) {
  fs = F.initializeFirestore(app, { ignoreUndefinedProperties: true });
}

/* ---------- banco de dados no mesmo formato que o app já usa ---------- */
const CODIGOS = { 'permission-denied': 'invalid_argument', 'invalid-argument': 'invalid_argument', 'resource-exhausted': 'quota_exceeded', 'unauthenticated': 'revoked', 'unavailable': 'unavailable' };
const erro = e => ({ code: CODIGOS[e && e.code] || 'unavailable', message: String((e && e.message) || e) });
const meta = s => ({ fromCache: s.metadata.fromCache, hasPendingWrites: s.metadata.hasPendingWrites });
const snapDoc = s => ({ id: s.id, exists: s.exists(), data: () => (s.exists() ? s.data() : undefined), metadata: meta(s) });
const snapQ = s => ({
  docs: s.docs.map(snapDoc), size: s.size, empty: s.empty, metadata: meta(s),
  docChanges: () => s.docChanges().map(c => ({ type: c.type, doc: snapDoc(c.doc), oldIndex: c.oldIndex, newIndex: c.newIndex })),
});
const novoId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join('');
const tenta = async fn => { try { return await fn(); } catch (e) { throw erro(e); } };

function docRef(path) {
  const r = F.doc(fs, path);
  return {
    id: r.id, path,
    get: () => tenta(async () => snapDoc(await F.getDoc(r))),
    set: d => tenta(() => F.setDoc(r, d)),
    update: d => tenta(() => F.updateDoc(r, d)),
    delete: () => tenta(() => F.deleteDoc(r)),
    onSnapshot: (ok, er) => F.onSnapshot(r, { includeMetadataChanges: true }, s => ok(snapDoc(s)), e => er && er(erro(e))),
    collection: sub => colRef(path + '/' + sub),
  };
}
function consulta(path, filtros) {
  const q = () => (filtros.length ? F.query(F.collection(fs, path), ...filtros) : F.collection(fs, path));
  return {
    where: (c, op, v) => consulta(path, [...filtros, F.where(c, op, v)]),
    orderBy: (c, dir) => consulta(path, [...filtros, F.orderBy(c, dir || 'asc')]),
    limit: n => consulta(path, [...filtros, F.limit(n)]),
    get: () => tenta(async () => snapQ(await F.getDocs(q()))),
    onSnapshot: (ok, er) => F.onSnapshot(q(), { includeMetadataChanges: true }, s => ok(snapQ(s)), e => er && er(erro(e))),
  };
}
function colRef(path) {
  return {
    ...consulta(path, []), path,
    doc: id => docRef(path + '/' + (id || novoId())),
    add: async d => { const r = docRef(path + '/' + novoId()); await r.set(d); return r; },
  };
}
const DB = { doc: docRef, collection: colRef };

/* ---------- login ---------- */
const TXT_ERRO = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.', 'auth/wrong-password': 'E-mail ou senha incorretos.', 'auth/user-not-found': 'E-mail ou senha incorretos.',
  'auth/invalid-email': 'E-mail inválido.', 'auth/email-already-in-use': 'Este e-mail já tem senha. Use “Entrar” ou “Esqueci a senha”.',
  'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.', 'auth/too-many-requests': 'Muitas tentativas. Espere alguns minutos e tente de novo.',
  'auth/network-request-failed': 'Sem internet. Verifique a conexão.',
};
const txtErro = e => TXT_ERRO[e && e.code] || 'Não deu certo. Tente de novo.';
let modo = 'entrar';

function telaLogin(aviso) {
  const titulo = { entrar: 'Entrar', criar: 'Primeiro acesso: criar senha', esqueci: 'Recuperar a senha' }[modo];
  mostrar(`<h2>${titulo}</h2>
    <label>E-mail<input id="lEmail" type="email" autocomplete="username" inputmode="email"></label>
    ${modo !== 'esqueci' ? `<label>Senha<input id="lSenha" type="password" autocomplete="${modo === 'criar' ? 'new-password' : 'current-password'}"></label>` : ''}
    <button class="lbtn" id="lGo" type="button">${{ entrar: 'Entrar', criar: 'Criar minha senha', esqueci: 'Enviar e-mail para trocar a senha' }[modo]}</button>
    <p class="lmsg">${aviso || ''}</p>
    <div class="llinks">
      ${modo !== 'entrar' ? '<button type="button" data-m="entrar">Já tenho senha: entrar</button>' : ''}
      ${modo !== 'criar' ? '<button type="button" data-m="criar">Primeiro acesso (criar senha)</button>' : ''}
      ${modo !== 'esqueci' ? '<button type="button" data-m="esqueci">Esqueci a senha</button>' : ''}
    </div>`);
  const em = localStorage.getItem('pmpa_email'); if (em) $l('#lEmail').value = em;
}
tela.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.m) { modo = b.dataset.m; telaLogin(); return; }
  if (b.id === 'lSair') { await A.signOut(auth); location.reload(); return; }
  if (b.id === 'lReenviar') { try { await A.sendEmailVerification(auth.currentUser); msg('E-mail de confirmação reenviado. Veja também a caixa de spam.'); } catch (er) { msg(txtErro(er), true); } return; }
  if (b.id === 'lJaConfirmei') { await auth.currentUser.reload(); await auth.currentUser.getIdToken(true); entrou(auth.currentUser); return; }
  if (b.id !== 'lGo') return;
  const email = ($l('#lEmail').value || '').trim().toLowerCase(), senha = $l('#lSenha') ? $l('#lSenha').value : '';
  if (!email) { msg('Digite o seu e-mail.', true); return; }
  try { localStorage.setItem('pmpa_email', email); } catch (er) {}
  b.disabled = true; msg('Aguarde…');
  try {
    if (modo === 'entrar') await A.signInWithEmailAndPassword(auth, email, senha);
    else if (modo === 'criar') { const r = await A.createUserWithEmailAndPassword(auth, email, senha); await A.sendEmailVerification(r.user); }
    else { await A.sendPasswordResetEmail(auth, email); msg('Enviamos um e-mail com o link para criar uma nova senha. Veja também a caixa de spam.'); }
  } catch (er) { msg(txtErro(er), true); }
  b.disabled = false;
});

let pronto = false;
async function entrou(u) {
  const email = (u.email || '').toLowerCase();
  if (!u.emailVerified) {
    mostrar(`<h2>Confirme o seu e-mail</h2><p>Enviamos um link de confirmação para <b>${email}</b>. Abra o e-mail, toque no link e depois volte aqui.</p>
      <button class="lbtn" id="lJaConfirmei" type="button">Já confirmei</button><p class="lmsg"></p>
      <div class="llinks"><button type="button" id="lReenviar">Reenviar o e-mail</button><button type="button" id="lSair">Sair</button></div>`);
    return;
  }
  let papel = null, vinculo = null;
  if (email === ADMIN) papel = 'admin';
  else {
    try { const d = await F.getDoc(F.doc(fs, 'papeis/' + email)); if (d.exists()) { vinculo = d.data(); papel = vinculo.papel === 'admin' ? 'admin' : vinculo.papel === 'acomp' ? 'acomp' : 'func'; } } catch (e) {}
  }
  if (!papel) {
    mostrar(`<h2>Acesso ainda não liberado</h2><p>O e-mail <b>${email}</b> ainda não foi liberado. Peça à administradora para liberar o seu acesso no app e depois toque em “Tentar de novo”.</p>
      <button class="lbtn" id="lJaConfirmei" type="button">Tentar de novo</button><p class="lmsg"></p><div class="llinks"><button type="button" id="lSair">Sair</button></div>`);
    return;
  }
  tela.hidden = true;
  if (pronto) return; pronto = true;
  const sair = document.createElement('button');
  sair.type = 'button'; sair.className = 'sairBtn'; sair.textContent = 'Sair'; sair.title = email;
  sair.onclick = async () => { await A.signOut(auth); location.reload(); };
  document.body.appendChild(sair);
  const USER = {
    id: async () => u.uid, me: async () => ({ id: u.uid, name: (vinculo && vinculo.nome) || '' }),
    isOwner: async () => papel === 'admin', canEdit: async () => papel === 'admin',
    can: async () => papel !== 'acomp', profiles: async () => ({}), search: async () => [],
    vinculo: async () => vinculo,
  };
  window.__appPronto({ db: DB, user: USER, downloads: null });
}
A.onAuthStateChanged(auth, u => { if (u) entrou(u); else { modo = 'entrar'; telaLogin(); } });
