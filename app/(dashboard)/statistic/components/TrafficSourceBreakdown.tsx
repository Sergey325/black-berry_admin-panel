import {trafficSourceIcons} from "@/app/lib/trafficSources";
import type {TrafficSource} from "@prisma/client";

interface Props {
    data: {trafficSource: string | null; count: number}[];
}

const isTrafficSource = (value: string): value is TrafficSource => value in trafficSourceIcons;

export default function TrafficSourceBreakdown({data}: Props) {
    const total = data.reduce((sum, item) => sum + item.count, 0);

    if (total === 0) {
        return <p className="py-8 text-center text-gray-400">Замовлень за цей період ще немає</p>;
    }

    return (
        <div className="space-y-4">
            {data.map((item) => {
                const source = item.trafficSource !== null && isTrafficSource(item.trafficSource)
                    ? trafficSourceIcons[item.trafficSource]
                    : null;
                const Icon = source?.icon;

                return (
                    <div key={item.trafficSource ?? "unknown"}>
                        <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                            <span className="flex min-w-0 items-center gap-2">
                                {Icon && <span className="flex size-6 shrink-0 items-center justify-center"><Icon className={`shrink-0 ${source.className}`} aria-hidden="true"/></span>}
                                <span className="truncate">{source?.label ?? item.trafficSource ?? "Не вказано"}</span>
                            </span>
                            <span className="shrink-0 text-gray-500">{item.count}</span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-gray-100">
                            <div className={`h-full rounded-full ${source?.barClassName ?? "bg-gray-400"}`} style={{width: `${(item.count / total) * 100}%`}}/>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
