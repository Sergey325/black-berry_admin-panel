"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import axios from "axios";
import {MdAdd, MdEdit} from "react-icons/md";
import {FiCheck, FiEye, FiEyeOff, FiTrash2, FiX} from "react-icons/fi";
import ToolTip from "@/app/components/ToolTip";
import type {IWorker} from "@/app/actions/getWorkers";

type Props = {
    workers: IWorker[];
};

const inputClass =
    "rounded-lg border border-gray-300 bg-white px-3 py-2 outline-none transition focus:border-gray-500 focus:ring-2 focus:ring-gray-200";
const iconButtonClass =
    "inline-flex size-9 items-center justify-center rounded-lg text-gray-500 transition";

const getErrorMessage = (error: unknown, fallback: string) => (
    axios.isAxiosError<{error?: string}>(error) ? error.response?.data?.error ?? fallback : fallback
);

const WorkersPanel = ({workers}: Props) => {
    const router = useRouter();
    const [newName, setNewName] = useState("");
    const [editingId, setEditingId] = useState<number | null>(null);
    const [editingName, setEditingName] = useState("");
    const [error, setError] = useState<string | null>(null);

    const run = async (request: () => Promise<unknown>, fallback: string) => {
        setError(null);
        try {
            await request();
            router.refresh();
            return true;
        } catch (error: unknown) {
            setError(getErrorMessage(error, fallback));
            return false;
        }
    };

    const handleCreate = async () => {
        if (!newName.trim()) return;
        if (await run(() => axios.post("/api/worker", {name: newName.trim()}), "Помилка створення")) {
            setNewName("");
        }
    };

    const handleRename = async (id: number) => {
        if (!editingName.trim()) return;
        if (await run(() => axios.put(`/api/worker/${id}`, {name: editingName.trim()}), "Помилка редагування")) {
            setEditingId(null);
        }
    };

    return (
        <div className="flex w-full flex-col gap-2 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            {error && <p className="text-sm text-red-600">{error}</p>}

            {workers.map((worker) => (
                <div key={worker.id} className="flex items-center gap-2">
                    {editingId === worker.id ? (
                        <>
                            <input
                                autoFocus
                                value={editingName}
                                onChange={(event) => setEditingName(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") void handleRename(worker.id);
                                    if (event.key === "Escape") setEditingId(null);
                                }}
                                className={`${inputClass} flex-1 text-base`}
                            />
                            <ToolTip label="Зберегти">
                                <button type="button" onClick={() => void handleRename(worker.id)} aria-label="Зберегти" className={`${iconButtonClass} hover:bg-emerald-50 hover:text-emerald-800`}>
                                    <FiCheck className="size-5"/>
                                </button>
                            </ToolTip>
                            <ToolTip label="Скасувати">
                                <button type="button" onClick={() => setEditingId(null)} aria-label="Скасувати" className={`${iconButtonClass} hover:bg-red-50 hover:text-red-600`}>
                                    <FiX className="size-5"/>
                                </button>
                            </ToolTip>
                        </>
                    ) : (
                        <>
                            <span className={`flex-1 ${worker.isActive ? "" : "text-gray-400 line-through"}`}>{worker.name}</span>
                            <ToolTip label="Редагувати">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setEditingId(worker.id);
                                        setEditingName(worker.name);
                                        setError(null);
                                    }}
                                    aria-label="Редагувати працівника"
                                    className={`${iconButtonClass} hover:bg-blue-50 hover:text-blue-600`}
                                >
                                    <MdEdit className="size-5"/>
                                </button>
                            </ToolTip>
                            <ToolTip label={worker.isActive ? "Деактивувати" : "Активувати"}>
                                <button
                                    type="button"
                                    onClick={() => void run(() => axios.put(`/api/worker/${worker.id}`, {isActive: !worker.isActive}), "Помилка редагування")}
                                    aria-label={worker.isActive ? "Деактивувати працівника" : "Активувати працівника"}
                                    className={`${iconButtonClass} hover:bg-gray-200 hover:text-gray-900`}
                                >
                                    {worker.isActive ? <FiEye className="size-5"/> : <FiEyeOff className="size-5"/>}
                                </button>
                            </ToolTip>
                            <ToolTip label="Видалити">
                                <button
                                    type="button"
                                    onClick={() => void run(() => axios.delete(`/api/worker/${worker.id}`), "Помилка видалення")}
                                    aria-label="Видалити працівника"
                                    className={`${iconButtonClass} hover:bg-red-50 hover:text-red-600`}
                                >
                                    <FiTrash2 className="size-5"/>
                                </button>
                            </ToolTip>
                        </>
                    )}
                </div>
            ))}

            <div className="mt-1 flex items-center gap-2">
                <input
                    placeholder="Ім'я нового працівника"
                    value={newName}
                    onChange={(event) => setNewName(event.target.value)}
                    onKeyDown={(event) => event.key === "Enter" && void handleCreate()}
                    className={`${inputClass} flex-1 text-sm`}
                />
                <ToolTip label="Додати">
                    <button type="button" onClick={() => void handleCreate()} aria-label="Додати" className={`${iconButtonClass} hover:bg-emerald-50 hover:text-emerald-800`}>
                        <MdAdd className="size-6 md:size-7"/>
                    </button>
                </ToolTip>
            </div>
        </div>
    );
};

export default WorkersPanel;
