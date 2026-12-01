import {FaFacebook, FaGoogle, FaInstagram, FaTelegram} from "react-icons/fa";
import { FaMeta } from "react-icons/fa6";
import {CgShapeSquare} from "react-icons/cg";
import type {TrafficSource} from "@prisma/client";

export const trafficSourceIcons = {
    FACEBOOK: {
        icon: FaFacebook,
        label: "Facebook",
        className: "text-blue-600 size-4.5",
        barClassName: "bg-blue-600",
    },
    INSTAGRAM: {
        icon: FaInstagram,
        label: "Instagram",
        className: "text-pink-600 size-5",
        barClassName: "bg-pink-600",
    },
    TELEGRAM: {
        icon: FaTelegram,
        label: "Telegram",
        className: "text-sky-600 size-5",
        barClassName: "bg-sky-600",
    },
    PROM: {
        icon: CgShapeSquare,
        label: "Prom",
        className: "text-purple-700 size-6",
        barClassName: "bg-purple-700",
    },
    GOOGLE_SEARCH: {
        icon: FaGoogle,
        label: "Google Search",
        className: "text-blue-500 size-4",
        barClassName: "bg-blue-500",
    },
    GOOGLE_FREE_LISTING: {
        icon: FaGoogle,
        label: "Google Free Listing",
        className: "text-green-600",
        barClassName: "bg-green-600",
    },
} as const satisfies Record<TrafficSource, {
    icon: typeof FaFacebook;
    label: string;
    className: string;
    barClassName: string;
}>;
