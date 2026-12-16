// Which daemon a link connects to (decided 2026-12-04, docs/refactor/plan/threads-store.md): a host
// address says how this desktop reaches a daemon, so it belongs to the daemon layer; features import
// it from here. The hosts' state (their list, how each link is doing) is the projects context's.
// A daemon's own id, the one phones and the shared data use, is HostId from @zomfy/protocol
// (docs/specs/shared-host-identity.md); the desktop's own state stays keyed by address.

/** 'local' is the desktop's own OS; 'wsl:<distro>' a daemon inside WSL; 'ssh:<alias or user@host[:port]>' one on an SSH host. */
export type HostAddress = string

/** The host of the desktop's own OS. */
export const LOCAL_HOST: HostAddress = 'local'

export const isSshHost = (address: HostAddress): boolean => address.startsWith('ssh:')
