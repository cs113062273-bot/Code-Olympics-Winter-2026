// The static page frame. Modules that need the dialog or notification import them from here,
// which guarantees the markup exists before any of them runs.

export const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="topbar">
    <div class="wrap top-inner">
      <div class="brand"><div class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></div><span>RosterDelta</span><small>Certified roster repair</small></div>
      <div class="toolbar">
        <button class="button ghost stress-button" data-action="stress">Stress test</button>
        <button class="button ghost" data-action="import">Import roster</button>
        <button class="button ghost" data-action="editor">Edit roster</button>
        <button class="button ghost" data-action="verify-file">Verify a proof file</button>
      </div>
    </div>
  </header>
  <main class="wrap" id="workspace" aria-label="Roster repair" aria-busy="true"><div class="loading">Loading roster…</div></main>
  <footer class="wrap footer"><span>Times in UTC. Rosters and proofs stay on this device.</span></footer>
  <dialog id="dialog" aria-labelledby="dialog-title"></dialog>
  <input type="file" id="roster-file" accept="application/json,.json" hidden>
  <input type="file" id="proof-file" accept="application/json,.json" hidden>
  <div id="notification" class="notification" role="status" aria-live="polite"></div>`

export const dialog = document.querySelector<HTMLDialogElement>('#dialog')!
export const notification = document.querySelector<HTMLElement>('#notification')!
