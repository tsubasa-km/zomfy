// Which daemon a link connects to (decided 2026-12-04, docs/refactor/plan/threads-store.md): a host id
// names the daemon, so it belongs to the daemon layer; features import it from here. The hosts' state
// (their list, how each link is doing) is the projects context's.

/** 'local' is the desktop's own OS; 'wsl:<distro>' a daemon inside WSL; 'ssh:<alias or user@host[:port]>' one on an SSH host. */
export type HostId = string

/** The host of the desktop's own OS. */
export const LOCAL_HOST: HostId = 'local'
