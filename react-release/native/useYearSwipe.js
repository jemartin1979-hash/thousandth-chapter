import React from "react";
export function useYearSwipe(y,getRange,yearChange) {
  const swipeStart = React.useRef(null);
  function cancelSwipe() {
    swipeStart.current = null;
  }
  function swipeYear({nativeEvent: e}, end) {
    const start = swipeStart.current;
    if (!start || start.year !== y || e.touches?.length > (end ? 0 : 1)) return cancelSwipe();
    const dx = e.pageX - start.x, dy = e.pageY - start.y;
    if (Math.abs(dy) > 8 && Math.abs(dx) < 1.5 * Math.abs(dy)) return cancelSwipe();
    if (!end) return;
    cancelSwipe();
    if (Math.abs(dx) < 36 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    const range = getRange();
    const next = y + (dx < 0 ? 1 : -1);
    if (next >= range.at(-1) && next <= range[0]) yearChange(next);
  }
  const yearGestures = {
    testID: "year-in-books",
    onTouchStart: ({nativeEvent: e}) => {
      swipeStart.current = e.touches?.length > 1 ? null : {x:e.pageX, y:e.pageY, year:y};
    },
    onTouchMove: e => swipeYear(e, false),
    onTouchCancel: cancelSwipe,
    onTouchEnd: e => swipeYear(e, true),
  };
  return {yearGestures,cancelSwipe};
}
