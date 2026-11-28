export function shouldFollowRecordBottom(
  update: 'scope' | 'send' | 'layout',
  wasAtBottom: boolean,
  revealingSearch: boolean,
) {
  return !revealingSearch && (update !== 'layout' || wasAtBottom);
}
