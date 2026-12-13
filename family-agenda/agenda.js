const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export function readAgenda(doc) {
  const paragraphs = doc.body?.content || [];
  let source = '';
  for (const item of paragraphs) {
    if (item.sectionBreak && !source && item.endIndex === 1) continue;
    if (!item.paragraph || item.startIndex !== source.length + 1) {
      throw new Error('The agenda must be a Google Doc with a plain JSON body.');
    }
    for (const element of item.paragraph.elements) {
      const text = element.textRun?.content;
      if (typeof text !== 'string' || element.startIndex !== source.length + 1 ||
          element.endIndex !== element.startIndex + text.length ||
          element.suggestedInsertionIds?.length || element.suggestedDeletionIds?.length) {
        throw new Error('The agenda body contains unsupported elements or unresolved suggestions.');
      }
      source += text;
    }
    if (item.endIndex !== source.length + 1) throw new Error('Unexpected agenda text positions.');
  }

  let data;
  try {
    data = JSON.parse(source);
  } catch {
    throw new Error('The selected document does not contain valid agenda JSON.');
  }
  const lists = ['events', 'tasks', 'changes', 'upcoming', 'sources'];
  if (data?.version !== 1 || !datePattern.test(data.weekStart) || !datePattern.test(data.weekEnd) ||
      !lists.every(key => Array.isArray(data[key])) ||
      !lists.every(key => data[key].every(item => item && (key === 'changes' || key === 'sources'
        ? typeof item === 'string' || typeof item === 'object'
        : typeof item === 'object')))) {
    throw new Error('The selected document is not a compatible Family Agenda.');
  }
  return { data, source, revision: doc.revisionId };
}

// Locate the existing JSON token in the original text. Docs and JS both count UTF-16 units.
export function checklistUpdate(agenda, taskIndex, completed) {
  if (!agenda.revision) throw new Error('You need edit access to sync checklist changes.');
  const task = agenda.data.tasks[taskIndex];
  if (typeof task?.id !== 'string' || !task.id || agenda.data.tasks.filter(item => item.id === task.id).length !== 1) {
    throw new Error('The task needs a unique ID before its completion can be synced.');
  }
  if (task.completed !== undefined && typeof task.completed !== 'boolean') {
    throw new Error('This task has an invalid completion field.');
  }

  const tokens = agenda.source.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[-+.\dEe]+|true|false|null|[{}\[\],:]/g);
  let current = tokens.next().value;
  let edit;
  const target = ['tasks', taskIndex];
  function advance() { current = tokens.next().value; }
  function visit(path) {
    const [token] = current;
    if (token === '{') {
      const isTask = path.length === target.length && path.every((key, index) => key === target[index]);
      const keys = new Set();
      advance();
      while (current[0] !== '}') {
        const name = JSON.parse(current[0]);
        if (keys.has(name)) throw new Error('The agenda contains duplicate JSON fields.');
        keys.add(name);
        advance(); // colon
        advance(); // value
        if (isTask && name === 'completed') {
          edit = { start: current.index, length: current[0].length, text: String(completed) };
        }
        visit([...path, name]);
        if (current[0] === ',') advance();
      }
      if (isTask && !keys.has('completed')) {
        edit = { start: current.index, length: 0, text: `${keys.size ? ',' : ''}"completed":${completed}` };
      }
    } else if (token === '[') {
      advance();
      for (let index = 0; current[0] !== ']'; index++) {
        visit([...path, index]);
        if (current[0] === ',') advance();
      }
    }
    advance();
  }
  visit([]);
  if (!edit) throw new Error('The selected task could not be located in the document.');

  const index = edit.start + 1;
  const requests = [];
  if (edit.length) {
    requests.push({ deleteContentRange: { range: { startIndex: index, endIndex: index + edit.length } } });
  }
  requests.push({ insertText: { location: { index }, text: edit.text } });
  return { writeControl: { requiredRevisionId: agenda.revision }, requests };
}
