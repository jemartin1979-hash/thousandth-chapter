import React from "react";
import {Camera,useFrameProcessor,runAtTargetFps} from "react-native-vision-camera";
import {useResizePlugin} from "vision-camera-resize-plugin";
import {useRunOnJS} from "react-native-worklets-core";

// Only the average reaches the JS thread. Discard each tiny RGB sample immediately.
export const AutoLight = React.forwardRef(function AutoLight({sample,...props},ref){
  const {resize} = useResizePlugin();
  const report = useRunOnJS(sample,[sample]);
  const processor = useFrameProcessor(frame => {
    "worklet";
    runAtTargetFps(1, () => {
      "worklet";
      const rgb = resize(frame,{scale:{width:24,height:18},pixelFormat:"rgb",dataType:"uint8"});
      let sum = 0;
      for(let i=0;i<rgb.length;i++) sum += rgb[i];
      report(sum/rgb.length);
    });
  },[resize,report]);
  return <Camera {...props} ref={ref} frameProcessor={processor}/>;
});
