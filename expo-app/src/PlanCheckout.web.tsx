import { Alert, Pressable, Text, View } from 'react-native'

type Plan = { id: string; title: string }

export default function PlanCheckout({ plan }: { plan: Plan; userId: string; onActivated: () => void }) {
  return <View>
    <Pressable onPress={() => Alert.alert('Android app purchase', 'Google Play passes are purchased and verified in the Android app.')} style={{ borderRadius: 11, borderWidth: 1, borderColor: '#1748dc', paddingHorizontal: 13, paddingVertical: 9 }}>
      <Text style={{ color: '#1748dc', fontWeight: '800', fontSize: 12 }}>Android app · {plan.title}</Text>
    </Pressable>
  </View>
}
