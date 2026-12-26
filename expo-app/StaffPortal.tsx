import { Text, View } from 'react-native'

type PortalKind = 'admin' | 'vacancy'
export default function StaffPortal({ kind }: { kind: PortalKind; onClose: () => void }) {
  return <View><Text>{kind === 'admin' ? 'Administrator portal' : 'Vacancy team portal'}</Text></View>
}
