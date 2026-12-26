// Applying a photo changes only the open form. Save remains a separate action.
function withCover(book, cover) {
  const draft = { ...book, cover, coverZoom: 1, coverX: 50, coverY: 50 };
  delete draft.catalogCoverFrame;
  delete draft.catalogCoverApproved;
  delete draft.openLibraryCoverApprovedUrl;
  return draft;
}
module.exports = { withCover };
