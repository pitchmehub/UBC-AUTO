import React, { useState } from "react";
import { useListarHistorico, useGetExecucao } from "@workspace/api-client-react";
import { format, parseISO, differenceInSeconds } from "date-fns";
import { 
  History, Clock, CheckCircle2, XCircle, Activity, 
  ChevronRight, ArrowLeft, Terminal, AlertTriangle, Info
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { motion, AnimatePresence } from "framer-motion";

export default function Historico() {
  const [selectedExecId, setSelectedExecId] = useState<number | null>(null);

  const { data: historico, isLoading } = useListarHistorico();
  const { data: execucaoDetalhe, isLoading: isLoadingDetail } = useGetExecucao(
    selectedExecId || 0,
    { query: { enabled: !!selectedExecId } }
  );

  const formatDuration = (start: string, end?: string | null) => {
    if (!end) return "-";
    const secs = differenceInSeconds(parseISO(end), parseISO(start));
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}m ${s}s`;
  };

  if (selectedExecId) {
    return (
      <motion.div 
        initial={{ opacity: 0, x: 20 }}
        animate={{ opacity: 1, x: 0 }}
        className="space-y-6 h-full flex flex-col"
      >
        <div className="flex items-center gap-4">
          <Button variant="outline" size="icon" onClick={() => setSelectedExecId(null)}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Detalhes da Execução #{selectedExecId}</h1>
            {execucaoDetalhe && (
              <p className="text-muted-foreground mt-1 flex items-center gap-2">
                <Clock className="w-4 h-4" />
                {format(parseISO(execucaoDetalhe.iniciadoEm), "dd/MM/yyyy 'às' HH:mm:ss")}
                <span>•</span>
                Duração: {formatDuration(execucaoDetalhe.iniciadoEm, execucaoDetalhe.finalizadoEm)}
              </p>
            )}
          </div>
        </div>

        {isLoadingDetail ? (
          <Skeleton className="h-[500px] w-full" />
        ) : execucaoDetalhe ? (
          <div className="grid grid-cols-4 gap-6 flex-1 min-h-[500px]">
            <div className="col-span-1 space-y-4">
              <Card>
                <CardContent className="p-6">
                  <h3 className="font-semibold text-lg mb-4">Resumo</h3>
                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <span className="text-muted-foreground">Status</span>
                      <Badge variant="outline" className={
                        execucaoDetalhe.status === 'concluido' ? 'text-green-500 border-green-500/50' :
                        execucaoDetalhe.status === 'erro' ? 'text-destructive border-destructive/50' :
                        'text-primary border-primary/50'
                      }>
                        {execucaoDetalhe.status.toUpperCase()}
                      </Badge>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-muted-foreground">Total</span>
                      <span className="font-mono font-medium">{execucaoDetalhe.total}</span>
                    </div>
                    <div className="flex justify-between items-center text-green-500">
                      <span>Sucesso</span>
                      <span className="font-mono font-medium">{execucaoDetalhe.sucesso}</span>
                    </div>
                    <div className="flex justify-between items-center text-destructive">
                      <span>Erro</span>
                      <span className="font-mono font-medium">{execucaoDetalhe.erro}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
            
            <div className="col-span-3 flex flex-col bg-[#0d1117] rounded-lg border border-border overflow-hidden">
              <div className="bg-[#161b22] px-4 py-2 border-b border-border flex items-center gap-2 text-sm text-gray-400 font-mono">
                <Terminal className="w-4 h-4" />
                Saída do Sistema
              </div>
              <ScrollArea className="flex-1 p-4">
                <div className="font-mono text-sm space-y-1">
                  {execucaoDetalhe.logs?.length === 0 ? (
                    <div className="text-gray-500 italic">Nenhum log registrado.</div>
                  ) : (
                    execucaoDetalhe.logs?.map((log, i) => (
                      <div key={i} className="flex gap-4">
                        <span className="text-gray-600 shrink-0 select-none">
                          {format(parseISO(log.criadoEm), "HH:mm:ss")}
                        </span>
                        <span className="w-20 shrink-0 select-none">
                          {log.nivel === 'info' && <span className="text-blue-400 flex items-center gap-1"><Info className="w-3 h-3"/> INFO</span>}
                          {log.nivel === 'aviso' && <span className="text-yellow-400 flex items-center gap-1"><AlertTriangle className="w-3 h-3"/> WARN</span>}
                          {log.nivel === 'erro' && <span className="text-red-400 flex items-center gap-1"><XCircle className="w-3 h-3"/> ERROR</span>}
                        </span>
                        <span className={`break-words ${
                          log.nivel === 'erro' ? 'text-red-300' :
                          log.nivel === 'aviso' ? 'text-yellow-300' :
                          'text-gray-300'
                        }`}>
                          {log.mensagem}
                          {log.dossieId && (
                            <span className="text-gray-500 ml-2">[Dossiê {log.dossieId}]</span>
                          )}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>
            </div>
          </div>
        ) : null}
      </motion.div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Histórico de Execuções</h1>
        <p className="text-muted-foreground mt-1">Consulte o resultado de lotes processados anteriormente.</p>
      </div>

      <div className="space-y-4">
        {isLoading ? (
          [...Array(5)].map((_, i) => <Skeleton key={i} className="h-20 w-full" />)
        ) : historico?.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center p-12 text-muted-foreground">
              <History className="w-12 h-12 mb-4 opacity-20" />
              <p>O histórico está vazio.</p>
            </CardContent>
          </Card>
        ) : (
          historico?.map((exec) => (
            <Card 
              key={exec.id} 
              className="cursor-pointer hover:border-primary/50 transition-colors group"
              onClick={() => setSelectedExecId(exec.id)}
            >
              <CardContent className="p-4 flex items-center justify-between">
                <div className="flex items-center gap-6">
                  <div className={`w-2 h-12 rounded-full ${
                    exec.status === 'concluido' ? 'bg-green-500' :
                    exec.status === 'erro' ? 'bg-destructive' :
                    exec.status === 'em_andamento' ? 'bg-primary' :
                    'bg-orange-500'
                  }`} />
                  
                  <div>
                    <h3 className="font-bold text-lg flex items-center gap-2">
                      Execução #{exec.id}
                      <Badge variant="outline" className="text-xs font-normal">
                        {exec.status.replace('_', ' ')}
                      </Badge>
                    </h3>
                    <div className="text-sm text-muted-foreground flex items-center gap-4 mt-1">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {format(parseISO(exec.iniciadoEm), "dd/MM/yyyy HH:mm:ss")}
                      </span>
                      <span>•</span>
                      <span>Duração: {formatDuration(exec.iniciadoEm, exec.finalizadoEm)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-8">
                  <div className="flex gap-4">
                    <div className="text-center">
                      <div className="text-xl font-mono">{exec.total}</div>
                      <div className="text-xs text-muted-foreground uppercase">Total</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xl font-mono text-green-500">{exec.sucesso}</div>
                      <div className="text-xs text-muted-foreground uppercase">Sucesso</div>
                    </div>
                    <div className="text-center">
                      <div className="text-xl font-mono text-destructive">{exec.erro}</div>
                      <div className="text-xs text-muted-foreground uppercase">Erro</div>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors" />
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
