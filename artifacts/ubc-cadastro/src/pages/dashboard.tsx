import React from "react";
import { useQuery } from "@tanstack/react-query";
import { 
  useGetResumo, 
  useGetStatusProcessamento, 
  useListarHistorico,
  useIniciarProcessamento,
  usePararProcessamento,
  getGetResumoQueryKey,
  getGetStatusProcessamentoQueryKey
} from "@workspace/api-client-react";
import { Link } from "wouter";
import { 
  Play, 
  Square, 
  FileText, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Activity,
  AlertCircle
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { format, parseISO } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

export default function Dashboard() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: resumo, isLoading: isLoadingResumo } = useGetResumo();
  
  const { data: statusProcessamento } = useGetStatusProcessamento({
    query: { refetchInterval: 3000 }
  });

  const { data: historico, isLoading: isLoadingHistorico } = useListarHistorico();
  
  const iniciarProcessamento = useIniciarProcessamento({
    mutation: {
      onSuccess: () => {
        toast({
          title: "Processamento iniciado",
          description: "A fila está sendo processada.",
        });
        queryClient.invalidateQueries({ queryKey: getGetStatusProcessamentoQueryKey() });
      },
      onError: (error: any) => {
        toast({
          title: "Erro ao iniciar",
          description: error?.message || "Ocorreu um erro ao tentar iniciar o processamento.",
          variant: "destructive",
        });
      }
    }
  });

  const pararProcessamento = usePararProcessamento({
    mutation: {
      onSuccess: () => {
        toast({
          title: "Processamento interrompido",
          description: "O processamento foi parado com sucesso.",
        });
        queryClient.invalidateQueries({ queryKey: getGetStatusProcessamentoQueryKey() });
      },
      onError: (error: any) => {
        toast({
          title: "Erro ao parar",
          description: error?.message || "Ocorreu um erro ao tentar parar o processamento.",
          variant: "destructive",
        });
      }
    }
  });

  const isRunning = statusProcessamento?.emAndamento;
  const progressPercent = statusProcessamento?.total && statusProcessamento.total > 0
    ? (statusProcessamento.atual / statusProcessamento.total) * 100
    : 0;

  const recentHistorico = historico?.slice(0, 5) || [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground mt-1">Visão geral do sistema de cadastro de obras.</p>
        </div>
        <div className="flex gap-3">
          <Link href="/upload">
            <Button variant="outline">Novo Upload</Button>
          </Link>
          {isRunning ? (
            <Button 
              variant="destructive" 
              onClick={() => pararProcessamento.mutate()}
              disabled={pararProcessamento.isPending}
            >
              <Square className="w-4 h-4 mr-2" />
              Parar Processamento
            </Button>
          ) : (
            <Button 
              onClick={() => iniciarProcessamento.mutate({ data: {} })}
              disabled={iniciarProcessamento.isPending || !resumo?.pendentes}
            >
              <Play className="w-4 h-4 mr-2" />
              Iniciar Fila
            </Button>
          )}
        </div>
      </div>

      {/* Processing Status Banner */}
      {isRunning && (
        <Card className="border-primary/50 bg-primary/5">
          <CardContent className="pt-6">
            <div className="flex items-center gap-4 mb-4">
              <Activity className="w-8 h-8 text-primary animate-pulse" />
              <div className="flex-1">
                <h3 className="font-semibold text-lg flex items-center gap-2">
                  Processamento em andamento
                  <Badge variant="outline" className="bg-background text-primary border-primary">Ativo</Badge>
                </h3>
                <p className="text-sm text-muted-foreground">{statusProcessamento.statusTexto}</p>
              </div>
              <div className="text-right">
                <p className="font-mono text-xl font-bold">
                  {statusProcessamento.atual} / {statusProcessamento.total}
                </p>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Dossiês</p>
              </div>
            </div>
            <Progress value={progressPercent} className="h-2" />
          </CardContent>
        </Card>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total de Dossiês</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {isLoadingResumo ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="text-3xl font-bold">{resumo?.total || 0}</div>
            )}
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Pendentes</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {isLoadingResumo ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="text-3xl font-bold">{resumo?.pendentes || 0}</div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Processados OK</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            {isLoadingResumo ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="text-3xl font-bold">{resumo?.processados || 0}</div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Com Erro</CardTitle>
            <AlertCircle className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            {isLoadingResumo ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="text-3xl font-bold">{resumo?.erros || 0}</div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent History */}
      <Card>
        <CardHeader>
          <CardTitle>Últimas Execuções</CardTitle>
          <CardDescription>Histórico recente de processamento em lote</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoadingHistorico ? (
            <div className="space-y-3">
              {[...Array(3)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : recentHistorico.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              Nenhuma execução registrada ainda.
            </div>
          ) : (
            <div className="space-y-4">
              {recentHistorico.map((exec) => (
                <Link key={exec.id} href={`/historico?id=${exec.id}`}>
                  <div className="flex items-center justify-between p-4 rounded-lg border border-border bg-card hover:bg-muted/50 transition-colors cursor-pointer group">
                    <div className="flex items-center gap-4">
                      <div className={`p-2 rounded-full ${
                        exec.status === 'concluido' ? 'bg-green-500/10 text-green-500' :
                        exec.status === 'erro' ? 'bg-destructive/10 text-destructive' :
                        exec.status === 'em_andamento' ? 'bg-primary/10 text-primary' :
                        'bg-orange-500/10 text-orange-500'
                      }`}>
                        {exec.status === 'concluido' ? <CheckCircle2 className="w-5 h-5" /> :
                         exec.status === 'erro' ? <XCircle className="w-5 h-5" /> :
                         exec.status === 'em_andamento' ? <Activity className="w-5 h-5" /> :
                         <AlertCircle className="w-5 h-5" />}
                      </div>
                      <div>
                        <div className="font-medium group-hover:text-primary transition-colors">
                          Execução #{exec.id}
                        </div>
                        <div className="text-sm text-muted-foreground flex items-center gap-2">
                          <Clock className="w-3 h-3" />
                          {format(parseISO(exec.iniciadoEm), "dd/MM/yyyy HH:mm:ss")}
                          {exec.finalizadoEm && ` - ${format(parseISO(exec.finalizadoEm), "HH:mm:ss")}`}
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex gap-4 text-sm">
                      <div className="text-center">
                        <div className="font-mono">{exec.total}</div>
                        <div className="text-xs text-muted-foreground uppercase">Total</div>
                      </div>
                      <div className="text-center">
                        <div className="font-mono text-green-500">{exec.sucesso}</div>
                        <div className="text-xs text-muted-foreground uppercase">OK</div>
                      </div>
                      <div className="text-center">
                        <div className="font-mono text-destructive">{exec.erro}</div>
                        <div className="text-xs text-muted-foreground uppercase">Erro</div>
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
          <div className="mt-4 text-center">
            <Link href="/historico">
              <Button variant="link" className="text-muted-foreground hover:text-primary">
                Ver todo o histórico
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
