package com.rnports.floatingui

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class RNPortsFloatingUIPackage : ReactPackage {
  // RN only: register the observer module with Android autolinking.
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(RNPortsFloatingUIObserver(reactContext))

  // RN only: the package observes existing host views, so it registers no new view managers.
  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
