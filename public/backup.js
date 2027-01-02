// ===== Backup e restauração do banco de dados (admin) =====
(() => {
  const btnBaixar = document.getElementById('btnBaixarBackup');
  const btnRestaurar = document.getElementById('btnRestaurarBackup');
  const arquivo = document.getElementById('arquivoRestauracao');
  const status = document.getElementById('statusBackup');
  if (!btnBaixar || !btnRestaurar || !arquivo || !status) return;

  const MAX_BACKUP = 100 * 1024 * 1024;

  async function csrfAtual() {
    const resposta = await fetch('/api/auth/status', { cache: 'no-store' });
    const dados = await resposta.json();
    if (!resposta.ok || !dados.autenticado || !dados.csrfToken) {
      throw new Error('Sua sessão administrativa expirou. Entre novamente.');
    }
    window.tokenCSRF = dados.csrfToken;
    return dados.csrfToken;
  }

  arquivo.addEventListener('change', () => {
    const selecionado = arquivo.files && arquivo.files[0];
    btnRestaurar.disabled = !selecionado || selecionado.size === 0 || selecionado.size > MAX_BACKUP;
    if (!selecionado) {
      status.textContent = '';
    } else if (selecionado.size > MAX_BACKUP) {
      status.textContent = 'O arquivo excede o limite permitido de 100 MiB.';
    } else {
      status.textContent = 'Arquivo selecionado: ' + selecionado.name;
    }
  });

  btnBaixar.addEventListener('click', async () => {
    btnBaixar.disabled = true;
    status.textContent = 'Preparando backup...';
    try {
      const resposta = await fetch('/api/backup', { method: 'GET', cache: 'no-store' });
      if (!resposta.ok) {
        const mensagem = await resposta.text();
        throw new Error(mensagem || 'Não foi possível gerar o backup.');
      }
      const blob = await resposta.blob();
      if (!blob.size) throw new Error('O servidor retornou um arquivo vazio.');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'normas-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      status.textContent = 'Backup gerado e baixado com sucesso.';
    } catch (erro) {
      status.textContent = erro.message || 'Falha ao gerar o backup.';
    } finally {
      btnBaixar.disabled = false;
    }
  });

  btnRestaurar.addEventListener('click', async () => {
    const selecionado = arquivo.files && arquivo.files[0];
    if (!selecionado || selecionado.size === 0 || selecionado.size > MAX_BACKUP) return;
    const confirmar = window.confirm(
      'ATENÇÃO: a restauração substituirá os produtos, normas, solicitações, configurações e usuários atuais pelo conteúdo do backup. As sessões serão encerradas. A auditoria atual será preservada. Deseja continuar?'
    );
    if (!confirmar) return;
    const segundaConfirmacao = window.prompt('Para confirmar a restauração, digite RESTAURAR:');
    if (segundaConfirmacao !== 'RESTAURAR') {
      status.textContent = 'Restauração cancelada.';
      return;
    }

    btnRestaurar.disabled = true;
    btnBaixar.disabled = true;
    status.textContent = 'Validando e restaurando o banco de dados. Não feche esta página...';
    try {
      const token = await csrfAtual();
      const resposta = await fetch('/api/backup/restaurar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'x-csrf-token': token },
        body: selecionado,
        cache: 'no-store',
      });
      let dados = {};
      try { dados = await resposta.json(); } catch (erro) { /* resposta inesperada */ }
      if (!resposta.ok || !dados.ok) throw new Error(dados.erro || 'Não foi possível restaurar o backup.');
      status.textContent = dados.mensagem || 'Backup restaurado. Entre novamente.';
      arquivo.value = '';
      window.setTimeout(() => { window.location.href = '/login-admin'; }, 1800);
    } catch (erro) {
      status.textContent = erro.message || 'Falha ao restaurar o backup.';
      btnRestaurar.disabled = !arquivo.files || !arquivo.files[0];
      btnBaixar.disabled = false;
    }
  });
})();
