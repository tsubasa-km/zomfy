// The frame's tone from its URL (computer-frame.html?tone=acting|asking); a file of its own, as the
// app's content security policy allows no inline script.
document.getElementById('frame').className = new URLSearchParams(location.search).get('tone') === 'asking' ? 'frame asking' : 'frame acting'
