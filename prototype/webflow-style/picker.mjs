// Keep stable catalog IDs in the select and expose its labels through a native searchable input.
export function searchable(select, placeholder, optional = false) {
  const input = document.createElement('input');
  input.className = 'picker-search';
  const list = document.createElement('datalist');
  list.id = select.id + '-options';
  input.id = select.id + '-search';
  input.type = 'search';
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  input.setAttribute('list', list.id);
  input.required = !optional;
  select.required = false;
  select.hidden = true;
  select.before(input, list);
  function sync() {
    list.replaceChildren(...[...select.options].filter((o) => o.value).map((o) => new Option(o.text)));
    input.value = select.value ? select.selectedOptions[0].text : '';
    input.disabled = select.disabled;
    input.setCustomValidity('');
  }
  input.oninput = () => {
    const text = input.value.trim().toLowerCase();
    const match = [...select.options].find((o) => o.value && o.text.toLowerCase() === text);
    input.setCustomValidity(text && !match ? 'Choose an option from the list.' : '');
    if (match || !text) {
      const value = match?.value ?? '';
      if (select.value !== value) {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  };
  sync();
  return sync;
}

export function setOptionalChoices(select, choices, selected, emptyLabel) {
  select.replaceChildren(new Option(emptyLabel, ''), ...choices.map(({ id, name }) => new Option(name, id)));
  select.value = choices.some(({ id }) => id === selected) ? selected : '';
  select.parentElement.hidden = !choices.length;
}
