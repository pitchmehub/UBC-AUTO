import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Terminal, X, Minimize2, Maximize2, CircleDot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface LogLine {
  id: number;
  nivel: string;
  mensagem: string;
  ts: string;
}

interface LiveLogProps {
  isRunning: boolean;
  onClose?: () => void;
}

export function LiveLog({ isRunning, onClose }: LiveLogProps) {
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [minimized, setMinimized] = useState(false);
  const [connected, setConnected] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);
  const esRef = useRef<EventSource | null>(null);
  const counterRef = useRef(0);

  useEffect(() => {
    if (!isRunning) return;

    setLogs([]);
    const es = new EventSource("/api/processamento/eventos");
    esRef.current = es;

    es.onopen = () => setConnected(true);

    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        if (data.mensagem === "__FIM__") {
          setConnected(false);
          es.close();
          return;
        }
        setLogs(prev => [...prev, { id: counterRef.current++, ...data }]);
      } catch {
        // ignore parse errors
      }
    };

    es.onerror = () => {
      setConnected(false);
      es.close();
    };

    return () => {
      es.close();
      setConnected(false);
    };
  }, [isRunning]);

  useEffect(() => {
    if (!minimized) {
      logEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs, minimized]);

  const getLineColor = (nivel: string) => {
    switch (nivel) {
      case "erro": return "text-red-400";
      case "aviso": return "text-yellow-400";
      case "sistema": return "text-blue-400 opacity-60";
      default: return "text-green-300";
    }
  };

  const getLinePrefix = (nivel: string) => {
    switch (nivel) {
      case "erro": return "✗";
      case "aviso": return "⚠";
      case "sistema": return "·";
      default: return "›";
    }
  };

  if (!isRunning && logs.length === 0) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 20 }}
        className="rounded-xl border border-border overflow-hidden shadow-2xl bg-[#0d1117]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#161b22] border-b border-border">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 text-amber-400" />
            <span className="text-sm font-mono font-semibold text-white">Log em tempo real</span>
            {connected && (
              <span className="flex items-center gap-1 text-xs text-green-400">
                <CircleDot className="w-3 h-3 animate-pulse" />
                ao vivo
              </span>
            )}
            {!connected && logs.length > 0 && (
              <span className="text-xs text-muted-foreground">encerrado</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 hover:bg-white/10"
              onClick={() => setMinimized(v => !v)}
            >
              {minimized
                ? <Maximize2 className="w-3 h-3 text-muted-foreground" />
                : <Minimize2 className="w-3 h-3 text-muted-foreground" />
              }
            </Button>
            {onClose && (
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 hover:bg-white/10"
                onClick={onClose}
              >
                <X className="w-3 h-3 text-muted-foreground" />
              </Button>
            )}
          </div>
        </div>

        {/* Terminal body */}
        <AnimatePresence>
          {!minimized && (
            <motion.div
              initial={{ height: 0 }}
              animate={{ height: 320 }}
              exit={{ height: 0 }}
              className="overflow-hidden"
            >
              <div className="h-80 overflow-y-auto p-4 font-mono text-xs leading-relaxed">
                {logs.length === 0 && (
                  <span className="text-muted-foreground">Aguardando mensagens...</span>
                )}
                {logs.map((log) => (
                  <div key={log.id} className={cn("flex gap-2 mb-0.5", getLineColor(log.nivel))}>
                    <span className="opacity-40 shrink-0 select-none">
                      {new Date(log.ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </span>
                    <span className="shrink-0 select-none">{getLinePrefix(log.nivel)}</span>
                    <span className="break-all">{log.mensagem}</span>
                  </div>
                ))}
                <div ref={logEndRef} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
}
