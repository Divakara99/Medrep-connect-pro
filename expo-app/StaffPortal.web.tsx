import { Image, Linking, Pressable, Text, View } from 'react-native'

type PortalKind = 'admin' | 'vacancy'
export default function StaffPortal({ kind, onClose }: { kind: PortalKind; onClose: () => void }) {
  const uri = `https://medrepconnect.in/?portal=${kind}`
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, backgroundColor: '#f4f7fb' }}>
    <Image source={require('./assets/icon.png')} style={{ width: 64, height: 64, borderRadius: 18 }} accessibilityLabel="MedRep Connect Pro logo" />
    <Text style={{ fontSize: 20, color: '#172554', fontWeight: '800' }}>{kind === 'admin' ? 'Administrator portal' : 'Vacancy team portal'}</Text>
    <Text style={{ color: '#64748b', textAlign: 'center' }}>The restricted staff portal is available inside the Android app or on the website.</Text>
    <Pressable onPress={() => void Linking.openURL(uri)} style={{ backgroundColor: '#1748dc', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 }}><Text style={{ color: '#fff', fontWeight: '800' }}>Open secure portal</Text></Pressable>
    <Pressable onPress={onClose} style={{ padding: 10 }}><Text style={{ color: '#1748dc', fontWeight: '700' }}>Back</Text></Pressable>
  </View>
}
