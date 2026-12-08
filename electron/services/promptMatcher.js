const normalize = text => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();

// A fresh snapshot must contain a new occurrence of the prompt. Repeated
// snapshots, old menu text and response echoes alone must not advance a step.
class PromptMatcher {
  constructor() { this.text = ''; this.floor = 0; }
  observe(text) {
    const next = normalize(text);
    if (next === this.text) return;
    let prefix = 0;
    while (prefix < this.text.length && prefix < next.length && this.text[prefix] === next[prefix]) prefix++;
    // A cleared/repainted screen is a new output epoch.
    this.floor = Math.min(this.floor, prefix);
    this.text = next;
  }
  match(prompt) {
    const needle = normalize(prompt);
    const index = this.text.lastIndexOf(needle);
    return index >= 0 && index + needle.length > this.floor;
  }
  consumed() { this.floor = this.text.length; }
}

module.exports = PromptMatcher;
