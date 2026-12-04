/** 'local' is the desktop's own OS; 'wsl:<distro>' a daemon inside WSL; 'ssh:<alias or user@host[:port]>' one on an SSH host. */
export type HostId = string

/** The host of the desktop's own OS. */
export const LOCAL_HOST: HostId = 'local'
