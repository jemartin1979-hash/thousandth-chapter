import React from "react";
import {Modal,Platform} from "react-native";
import {SafeAreaProvider,SafeAreaView} from "react-native-safe-area-context";

// Android edge-to-edge Modal has its own window. Measure the insets in
// that window, not the underlying screen, including three-button and
// gesture navigation, rotation and display cutouts.
export function SafeModal({children,areaStyle,...props}){
 const android=Platform.OS==="android";
 return <Modal {...props} statusBarTranslucent={android} navigationBarTranslucent={android}>
  <SafeAreaProvider style={{flex:1}}>
   <SafeAreaView testID="modal-safe-area" mode="padding" edges={["top","left","right","bottom"]} style={[{flex:1},areaStyle]}>
    {children}
   </SafeAreaView>
  </SafeAreaProvider>
 </Modal>;
}
