// Pure validation/planning: never executes a command.
function checkReply(action) {
  if (!action || typeof action.input !== 'string' || action.input.length > 2000 || /[\x00-\x1f\x7f]/.test(action.input)) {
    throw new Error('Cada resposta deve ser uma linha de até 2.000 caracteres, sem teclas de controle. Use várias actions para várias linhas.');
  }
  if (typeof action.enter !== 'boolean' || (!action.input && !action.enter)) throw new Error('Informe enter: true ou false em cada resposta.');
}

function validateSteps(preset) {
  if (!Array.isArray(preset.steps)) throw new Error('A configuração steps deve ser uma lista.');
  const ids = new Set();
  for (const [index, step] of preset.steps.entries()) {
    const id = step.id || `step-${index + 1}`;
    if (typeof id !== 'string' || ids.has(id)) throw new Error('Cada passo deve ter um id único.');
    if (step.when && (!ids.has(step.when.step) || typeof step.when.equals !== 'string')) throw new Error('when deve apontar para um passo anterior e uma opção equals.');
    ids.add(id);
    if (step.waitFor !== undefined && (typeof step.waitFor !== 'string' || !step.waitFor.trim() || step.waitFor.length > 500)) throw new Error('waitFor deve conter um trecho específico da pergunta, com até 500 caracteres.');
    if (step.timeoutMs !== undefined && (!Number.isInteger(step.timeoutMs) || step.timeoutMs < 1000 || step.timeoutMs > 3600000)) throw new Error('timeoutMs deve estar entre 1.000 e 3.600.000 milissegundos.');
    if (step.options) {
      if (!step.waitFor || !Array.isArray(step.options) || !step.options.length) throw new Error('Um passo com options precisa de waitFor e opções.');
      const optionIds = new Set();
      for (const option of step.options) {
        if (typeof option.id !== 'string' || !option.id || optionIds.has(option.id) || !option.label) throw new Error('Cada opção precisa de id único e label.');
        optionIds.add(option.id);
        checkReply(option);
      }
    } else if (step.actions) {
      if (!Array.isArray(step.actions) || !step.actions.length) throw new Error('Cada passo deve ter uma lista actions.');
      for (const action of step.actions) checkReply(action);
      if (step.waitFor && step.actions.length !== 1) throw new Error('Use um passo por pergunta automática.');
    } else {
      if (!step.waitFor) throw new Error('Cada passo deve ter uma lista actions ou waitFor com input/options.');
      checkReply(step);
    }
  }
}

function prepare(preset, selections = {}) {
  validateSteps(preset);
  if (!selections || typeof selections !== 'object' || Array.isArray(selections)) throw new Error('Escolhas inválidas.');
  const known = new Set(preset.steps.map((s, i) => s.id || `step-${i + 1}`));
  for (const key of Object.keys(selections)) if (!known.has(key)) throw new Error('Escolha de um passo desconhecido.');
  const activeChoices = {};
  const steps = [];
  let closeOnFinish = false;
  for (const [index, step] of preset.steps.entries()) {
    const id = step.id || `step-${index + 1}`;
    if (step.when && activeChoices[step.when.step] !== step.when.equals) continue;
    let actions;
    if (step.options) {
      const selected = step.options.find(option => option.id === selections[id]);
      if (!selected) throw new Error(`Selecione uma opção para: ${step.title || id}.`);
      activeChoices[id] = selected.id;
      if (selected.closeOnFinish === true) closeOnFinish = true;
      actions = [selected];
    } else actions = step.actions || [step];
    steps.push({
      id, title: step.title || `Passo ${index + 1}`, description: step.description || '',
      actions: actions.map(action => ({
        label: action.label || 'Enviar resposta', input: action.input, enter: action.enter,
        waitFor: step.waitFor || null, timeoutMs: step.timeoutMs || 120000,
      })),
    });
  }
  return { ...preset, steps, closeOnFinish };
}

module.exports = { validateSteps, prepare };
