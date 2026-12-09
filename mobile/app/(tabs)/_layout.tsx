import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import type { ColorValue } from 'react-native';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

function tabIcon(
  focusedName: IoniconName,
  outlineName: IoniconName,
): (props: { color: ColorValue; focused: boolean; size: number }) => ReactNode {
  return ({ color, focused, size }) => (
    <Ionicons
      name={focused ? focusedName : outlineName}
      size={size}
      color={typeof color === 'string' ? color : '#7C859B'}
    />
  );
}

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#F5A623',
        tabBarInactiveTintColor: '#7C859B',
        tabBarStyle: {
          backgroundColor: '#11131A',
          borderTopColor: '#232634',
          borderTopWidth: 1,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: tabIcon('home', 'home-outline'),
        }}
      />
      <Tabs.Screen
        name="live"
        options={{
          title: 'Live Camera',
          tabBarIcon: tabIcon('camera', 'camera-outline'),
        }}
      />
      <Tabs.Screen
        name="recreate"
        options={{
          title: 'Recreate',
          tabBarIcon: tabIcon('sparkles', 'sparkles-outline'),
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          title: 'Explore',
          tabBarIcon: tabIcon('compass', 'compass-outline'),
        }}
      />
      <Tabs.Screen
        name="collection"
        options={{
          title: 'My Collection',
          tabBarIcon: tabIcon('albums', 'albums-outline'),
        }}
      />
    </Tabs>
  );
}
