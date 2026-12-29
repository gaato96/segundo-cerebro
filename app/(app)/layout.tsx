import { Sidebar } from '@/components/layout/Sidebar'
import { BottomBar } from '@/components/layout/BottomBar'
import { TopBar, MobileHeader } from '@/components/layout/TopBar'
import { AssistantLauncher } from '@/components/assistant/AssistantLauncher'
import { LazyOverlays } from '@/components/shared/LazyOverlays'
import { RegisterSW } from '@/components/layout/RegisterSW'
import { PcReminders } from '@/components/notifications/PcReminders'

// La IA puede tardar más que el límite por defecto (un plan de comidas, por ejemplo).
export const maxDuration = 120

export default function AppLayout({
    children,
}: {
    children: React.ReactNode
}) {
    return (
        <div className="flex h-[100dvh] overflow-hidden">
            <Sidebar />

            <main className="flex-1 min-w-0 overflow-y-auto pb-[88px] md:pb-0">
                <TopBar />
                <MobileHeader />
                {children}
            </main>

            <RegisterSW />
            <PcReminders />
            <AssistantLauncher />
            <LazyOverlays />

            <BottomBar />
        </div>
    )
}
