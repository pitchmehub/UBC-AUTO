import React, { useState } from "react";
import {
  useListarDossies,
  useDeletarDossie,
  useReprocessarDossie,
  useGetStatusProcessamento,
  useIniciarProcessamento,
  usePararProcessamento,
  useGetCredenciais,
  getListarDossiesQueryKey,
  getGetStatusProcessamentoQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { LiveLog } from "@/components/LiveLog";
import {
  Play, Square, Trash2, RotateCw, AlertTriangle,
  FileCheck, Clock, FileWarning, Search, Filter, Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { format, parseISO } from "date-fns";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export default function Fila() {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [showLog, setShowLog] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: credenciais } = useGetCredenciais();
  const { data: statusProcessamento } = useGetStatusProcessamento({
    query: {
      refetchInterval: (query) => {
        return query.state.data?.emAndamento ? 2000 : false;
      },
      refetchIntervalInBackground: true,
    },
  });

  const {
    data: dossies,
    isLoading,
  } = useListarDossies(
    statusFilter !== "all" ? { status: statusFilter } : undefined,
    {
      query: {
        refetchInterval: (query) => {
          return statusProcessamento?.emAndamento ? 3000 : false;
        },
      },
    }
  );

  const deletarDossie = useDeletarDossie({
    mutation: {
      onSuccess: () => {
        toast({ title: "Dossiê removido com sucesso" });
        queryClient.invalidateQueries({ queryKey: getListarDossiesQueryKey() });
      },
      onError: () => toast({ title: "Erro ao remover dossiê", variant: "destructive" }),
    },
  });

  const reprocessarDossie = useReprocessarDossie({
    mutation: {
      onSuccess: () => {
        toast({ title: "Dossiê retornado para fila com sucesso" });
        queryClient.invalidateQueries({ queryKey: getListarDossiesQueryKey() });
      },
      onError: () => toast({ title: "Erro ao reprocessar dossiê", variant: "destructive" }),
    },
  });

  const iniciarProcessamento = useIniciarProcessamento({
    mutation: {
      onSuccess: () => {
        toast({ title: "Processamento iniciado" });
        setShowLog(true);
        queryClient.invalidateQueries({ queryKey: getGetStatusProcessamentoQueryKey() });
      },
      onError: (err: any) => {
        const msg = err?.response?.data?.error ?? err?.message ?? "Erro desconhecido";
        toast({ title: "Não foi possível iniciar", description: msg, variant: "destructive" });
      },
    },
  });

  const pararProcessamento = usePararProcessamento({
    mutation: {
      onSuccess: () => {
        toast({ title: "Sinal de parada enviado" });
        queryClient.invalidateQueries({ queryKey: getGetStatusProcessamentoQueryKey() });
      },
    },
  });

  const isRunning = !!statusProcessamento?.emAndamento;
  const isConfigured = !!credenciais?.configurado;
  const temPendentes = dossies?.some((d) => d.status === "pendente");

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pendente":
        return (
          <Badge variant="secondary" className="bg-gray-500/10 text-gray-400 border-gray-500/20">
            <Clock className="w-3 h-3 mr-1" /> Pendente
          </Badge>
        );
      case "processando":
        return (
          <Badge variant="secondary" className="bg-blue-500/10 text-blue-400 border-blue-500/20">
            <Loader2 className="w-3 h-3 mr-1 animate-spin" /> Processando
          </Badge>
        );
      case "ok":
        return (
          <Badge variant="secondary" className="bg-green-500/10 text-green-400 border-green-500/20">
            <FileCheck className="w-3 h-3 mr-1" /> Concluído
          </Badge>
        );
      case "erro":
        return (
          <Badge variant="destructive" className="bg-red-500/10 text-red-400 border-red-500/20">
            <FileWarning className="w-3 h-3 mr-1" /> Erro
          </Badge>
        );
      case "invalido":
        return (
          <Badge variant="secondary" className="bg-orange-500/10 text-orange-400 border-orange-500/20">
            <AlertTriangle className="w-3 h-3 mr-1" /> Inválido
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Fila de Processamento</h1>
          <p className="text-muted-foreground mt-1">Gerencie os dossiês aguardando registro.</p>
        </div>
        <div className="flex items-center gap-3">
          {!isConfigured && (
            <div className="text-sm text-destructive flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              Configure credenciais primeiro
            </div>
          )}

          {isRunning ? (
            <>
              <div className="flex items-center gap-2 text-sm text-blue-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{statusProcessamento?.statusTexto || "Processando..."}</span>
                {statusProcessamento && statusProcessamento.total > 0 && (
                  <span className="text-muted-foreground">
                    ({statusProcessamento.atual}/{statusProcessamento.total})
                  </span>
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                className="border-blue-500/30 text-blue-400 hover:bg-blue-500/10"
                onClick={() => setShowLog((v) => !v)}
              >
                {showLog ? "Ocultar log" : "Ver log ao vivo"}
              </Button>
              <Button
                size="lg"
                variant="destructive"
                className="font-semibold"
                onClick={() => pararProcessamento.mutate({})}
              >
                <Square className="w-4 h-4 mr-2" />
                Parar
              </Button>
            </>
          ) : (
            <Button
              size="lg"
              className="font-semibold"
              disabled={!isConfigured || !temPendentes || iniciarProcessamento.isPending}
              onClick={() => iniciarProcessamento.mutate({ data: {} })}
            >
              {iniciarProcessamento.isPending ? (
                <Loader2 className="w-5 h-5 mr-2 animate-spin" />
              ) : (
                <Play className="w-5 h-5 mr-2" />
              )}
              Iniciar Processamento
            </Button>
          )}
        </div>
      </div>

      {/* Live log terminal */}
      {showLog && (
        <LiveLog isRunning={isRunning} onClose={() => setShowLog(false)} />
      )}

      {/* Filters */}
      <div className="flex gap-4 items-center bg-card p-4 rounded-lg border border-border">
        <div className="flex items-center gap-2 flex-1">
          <Search className="w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Buscar por título ou arquivo..."
            className="border-0 bg-transparent focus-visible:ring-0 px-0"
          />
        </div>
        <div className="w-px h-6 bg-border mx-2" />
        <div className="flex items-center gap-2 w-64">
          <Filter className="w-4 h-4 text-muted-foreground" />
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="border-0 bg-transparent focus:ring-0">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              <SelectItem value="pendente">Pendentes</SelectItem>
              <SelectItem value="processando">Processando</SelectItem>
              <SelectItem value="ok">Concluídos</SelectItem>
              <SelectItem value="erro">Com Erro</SelectItem>
              <SelectItem value="invalido">Inválidos</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Table */}
      <div className="border border-border rounded-lg bg-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead>Arquivo / Obra</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Titulares</TableHead>
              <TableHead>Data Criação</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              [...Array(5)].map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-10 w-48" /></TableCell>
                  <TableCell><Skeleton className="h-6 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-6 w-8" /></TableCell>
                  <TableCell><Skeleton className="h-6 w-24" /></TableCell>
                  <TableCell><Skeleton className="h-8 w-16 ml-auto" /></TableCell>
                </TableRow>
              ))
            ) : dossies?.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                  Nenhum dossiê encontrado.
                </TableCell>
              </TableRow>
            ) : (
              dossies?.map((dossie) => (
                <TableRow key={dossie.id} className="group">
                  <TableCell>
                    <div className="font-medium">{dossie.titulo || dossie.nomeArquivo}</div>
                    {dossie.titulo && (
                      <div className="text-xs text-muted-foreground font-mono truncate max-w-xs">
                        {dossie.nomeArquivo}
                      </div>
                    )}
                    {dossie.mensagem && dossie.status === "erro" && (
                      <div className="text-xs text-destructive mt-1 max-w-md truncate" title={dossie.mensagem}>
                        {dossie.mensagem}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>{getStatusBadge(dossie.status)}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="font-mono">
                      {(dossie.titulares as any[])?.length ?? 0}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {format(parseISO(dossie.criadoEm), "dd/MM/yyyy HH:mm")}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      {(dossie.status === "erro" || dossie.status === "invalido") && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => reprocessarDossie.mutate({ id: dossie.id })}
                          title="Reprocessar"
                          disabled={isRunning}
                        >
                          <RotateCw className="w-4 h-4 text-blue-500" />
                        </Button>
                      )}
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="hover:text-destructive"
                            disabled={isRunning && dossie.status === "processando"}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Remover dossiê?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Isso irá remover permanentemente o dossiê "{dossie.nomeArquivo}".
                              Esta ação não pode ser desfeita.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              onClick={() => deletarDossie.mutate({ id: dossie.id })}
                            >
                              Remover
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
