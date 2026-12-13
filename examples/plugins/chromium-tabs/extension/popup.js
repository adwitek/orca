const form = document.querySelector('form')
const code = document.querySelector('#code')
const label = document.querySelector('#label')
const status = document.querySelector('#status')
const disconnect = document.querySelector('#disconnect')

label.value = navigator.userAgent.includes('Edg/') ? 'Microsoft Edge' : 'Google Chrome'
const saved = (await chrome.storage.local.get('pairing')).pairing
if (saved) {
  disconnect.hidden = false
  label.value = saved.label
  status.textContent = 'Pairing saved. To switch profile or reconnect, enter a new code.'
}

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const match = /^(\d{1,5})\.([a-f0-9]{48})$/.exec(code.value.trim())
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) {
    status.textContent = 'Enter the full pairing code shown in Orca.'
    return
  }
  if (!(await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] }))) {
    status.textContent = 'Page access is needed to work on a selected tab.'
    return
  }
  const response = await fetch(`http://127.0.0.1:${match[1]}/orca-chromium-tabs/v1/pair`, {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: `Bearer ${match[2]}` },
    signal: AbortSignal.timeout(3000)
  }).catch(() => null)
  if (!response?.ok) {
    status.textContent = 'Orca did not accept the code. Show a new code in the Chromium Tabs panel.'
    return
  }
  await chrome.storage.local.set({
    pairing: { port: Number(match[1]), secret: match[2], label: label.value.trim() }
  })
  code.value = ''
  disconnect.hidden = false
  status.textContent = 'Pairing saved. Open @ in Orca to see available tabs.'
})

disconnect.addEventListener('click', async () => {
  await chrome.storage.local.remove('pairing')
  disconnect.hidden = true
  status.textContent = 'Disconnected.'
})
