// ===== Página de login do administrador =====
// Autenticação feita no servidor (POST /api/auth/login):
// - senha validada no servidor (comparação em tempo constante);
// - sessão em cookie HttpOnly/SameSite=Strict (12 h, deslizante);
// - rate limiting no servidor: 10 tentativas / 15 min por IP.

const formLogin = document.getElementById('formLogin');
const campoSenha = document.getElementById('campoSenha');
const btnEntrar = document.getElementById('btnEntrar');
const loginInfo = document.getElementById('loginInfo');
const loginErro = document.getElementById('loginErro');

// Se a administração não estiver configurada no servidor (ADMIN_PASSWORD
// ausente), avisa e bloqueia o envio — fail-closed, igual ao servidor.
async function verificarStatus() {
  try {
    const resposta = await fetch('/api/auth/status');
    const dados = await resposta.json();

    if (dados.autenticado) {
      // Já existe sessão válida: vai direto para a ferramenta
      window.location.href = '/admin';
      return;
    }
    if (!dados.configurado) {
      loginInfo.textContent =
        '⚠️ A administração não está configurada neste servidor. ' +
        'Defina a variável de ambiente ADMIN_PASSWORD e reinicie o servidor.';
      btnEntrar.disabled = true;
      campoSenha.disabled = true;
    }
  } catch (erro) {
    loginInfo.textContent = '❌ Não foi possível conectar ao servidor.';
    btnEntrar.disabled = true;
    campoSenha.disabled = true;
  }
}

formLogin.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (btnEntrar.disabled) return;

  loginErro.textContent = '';
  btnEntrar.disabled = true;
  const textoOriginal = btnEntrar.textContent;
  btnEntrar.textContent = 'Verificando...';

  try {
    const resposta = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ senha: campoSenha.value }),
    });
    const dados = await resposta.json();

    if (resposta.status === 429) {
      loginErro.textContent = dados.erro || 'Muitas tentativas. Aguarde antes de tentar novamente.';
      btnEntrar.textContent = textoOriginal;
      btnEntrar.disabled = true; // o rate limiting do servidor decide quando libera
      campoSenha.value = '';
      return;
    }
    if (!dados.ok) {
      loginErro.textContent = dados.erro || 'Não foi possível entrar.';
      campoSenha.value = '';
      campoSenha.focus();
      btnEntrar.textContent = textoOriginal;
      btnEntrar.disabled = false;
      return;
    }

    // Sucesso: o cookie de sessão já veio no resposta; entra na ferramenta
    window.location.href = '/admin';
  } catch (erro) {
    loginErro.textContent = '❌ Não foi possível conectar ao servidor.';
    btnEntrar.textContent = textoOriginal;
    btnEntrar.disabled = false;
  }
});

// Enter no campo também tenta entrar (comportamento padrão do formulário)
verificarStatus();