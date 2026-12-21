export type { MasterState } from './model/master-state'
export { masterFromLink } from './model/master-state'
export {
  answerAccessRequest,
  createMasterChat,
  dismissMasterNotice,
  getMaster,
  pairRelay,
  pauseMaster,
  relayAction,
  setMasterAskers,
  setMasterPageOpen,
  startMasterEvents,
  unpairRelay,
  updateMaster,
  useMaster
} from './model/master-store'
