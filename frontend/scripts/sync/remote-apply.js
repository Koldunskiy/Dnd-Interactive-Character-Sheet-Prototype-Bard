import { toSheetData } from "./diff-patch.js";
import { acknowledgeRemote, findRemoteUpdate, sameSheet } from "./remote.js";

export async function applyRemoteIfAny({
  store,
  context,
  getState,
  updateSessionState,
  mergeCharacterState,
  getCharacterDescriptor
}) {
  const clientKey = context.characterId;
  const update = await findRemoteUpdate({ store, clientKey });
  if (!update) return { status: "none" };
  const descriptor = getCharacterDescriptor(clientKey);
  if (!descriptor) return { status: "none" };
  if (sameSheet(toSheetData(getState()), update.sheet)) {
    await acknowledgeRemote(store, update.characterId);
    return { status: "unchanged" };
  }
  const result = updateSessionState(
    context,
    (draft) => mergeCharacterState(descriptor.defaults, { ...update.sheet, ui: draft.ui }),
    { metadata: { kind: "remote-apply", characterId: clientKey, version: update.version } }
  );
  if (result.status !== "applied") {
    return { status: "deferred", reason: result.reason ?? result.status };
  }
  await acknowledgeRemote(store, update.characterId);
  return { status: "applied", version: update.version };
}
