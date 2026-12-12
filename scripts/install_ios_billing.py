"""Install the local StoreKit plugin into a fresh Capacitor 7 target."""
from pathlib import Path

def install_billing(app):
    storyboard = app / 'Base.lproj/Main.storyboard'
    source = storyboard.read_text()
    marker = 'customClass="CAPBridgeViewController" customModule="Capacitor"'
    assert source.count(marker) == 1, 'Unexpected Capacitor Main storyboard'
    storyboard.write_text(source.replace(marker,
        'customClass="TTCBridgeViewController" customModule="App" customModuleProvider="target"'))
    delegate = app / 'AppDelegate.swift'
    with delegate.open('a') as swift:
        swift.write('\n' + (Path(__file__).resolve().parents[1] / 'native/ios/TTCBilling.swift').read_text())

if __name__ == '__main__':
    install_billing(Path('ios/App/App'))
