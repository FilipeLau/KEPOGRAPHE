// Tradução dos erros do login para mensagens ao usuário. Função pura, sem DOM e sem Firebase.

export function getCurrentDomain() {
  return window.location.hostname || window.location.host || 'localhost';
}

// Devolve { title, message, isHtml, showDomainBox, domain }.
// Quando isHtml é true, `message` contém marcação própria (negrito/itálico) e deve ir em innerHTML.
export function describeAuthError(error, domain = 'localhost') {
  const code = (error && error.code) || '';

  if (code === 'auth/unauthorized-domain') {
    return {
      title: 'Domínio não autorizado no Firebase Authentication',
      message: `O domínio <strong>${domain}</strong> ainda não consta na lista de domínios permitidos. Vá em <strong>Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains</strong>, clique em <em>Adicionar domínio</em> e inclua o domínio abaixo:`,
      isHtml: true,
      showDomainBox: true,
      domain
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      title: 'Pop-up bloqueado pelo navegador',
      message: `O navegador bloqueou a janela do Google para ${domain}. Permita pop-ups nas configurações do site e clique em "Entrar com Google" novamente.`,
      isHtml: false,
      showDomainBox: false,
      domain
    };
  }
  if (code === 'auth/popup-closed-by-user') {
    return {
      title: 'Janela fechada antes de concluir',
      message: 'A janela de login do Google foi fechada antes da conclusão. Tente novamente.',
      isHtml: false,
      showDomainBox: false,
      domain
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      title: 'Login com Google não ativado no Firebase',
      message: 'Ative o provedor Google em Firebase Console > Authentication > Sign-in method.',
      isHtml: false,
      showDomainBox: false,
      domain
    };
  }
  return {
    title: 'Erro ao entrar com Google',
    message: (error && error.message) || 'Não foi possível autenticar sua conta Google.',
    isHtml: false,
    showDomainBox: false,
    domain
  };
}
