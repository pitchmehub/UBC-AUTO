import React from "react";
import { 
  useGetCredenciais, 
  useSalvarCredenciais, 
  useLimparCredenciais,
  getGetCredenciaisQueryKey
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { 
  Settings, KeyRound, ShieldCheck, Save, Trash2, Eye, EyeOff
} from "lucide-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";

const credenciaisSchema = z.object({
  usuario: z.string().min(1, "Usuário é obrigatório"),
  senha: z.string().min(1, "Senha é obrigatória"),
  headless: z.boolean().default(true),
});

type CredenciaisFormValues = z.infer<typeof credenciaisSchema>;

export default function Configuracoes() {
  const [showPassword, setShowPassword] = React.useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: credenciais, isLoading } = useGetCredenciais();

  const form = useForm<CredenciaisFormValues>({
    resolver: zodResolver(credenciaisSchema),
    defaultValues: {
      usuario: "",
      senha: "",
      headless: true,
    }
  });

  const salvarCredenciais = useSalvarCredenciais({
    mutation: {
      onSuccess: () => {
        toast({ title: "Credenciais salvas com sucesso" });
        queryClient.invalidateQueries({ queryKey: getGetCredenciaisQueryKey() });
        form.reset({ usuario: "", senha: "", headless: form.getValues('headless') });
      },
      onError: () => {
        toast({ title: "Erro ao salvar credenciais", variant: "destructive" });
      }
    }
  });

  const limparCredenciais = useLimparCredenciais({
    mutation: {
      onSuccess: () => {
        toast({ title: "Credenciais removidas" });
        queryClient.invalidateQueries({ queryKey: getGetCredenciaisQueryKey() });
      },
      onError: () => {
        toast({ title: "Erro ao remover credenciais", variant: "destructive" });
      }
    }
  });

  const onSubmit = (data: CredenciaisFormValues) => {
    salvarCredenciais.mutate({ 
      data: { usuario: data.usuario, senha: data.senha } 
    });
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Configurações</h1>
        <p className="text-muted-foreground mt-1">Configure o acesso ao portal da UBC e preferências do sistema.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-primary" />
            Credenciais do Portal UBC
          </CardTitle>
          <CardDescription>
            Estas credenciais serão usadas pelo robô para automatizar o registro de obras no portal da associação.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <div className="space-y-6">
              {credenciais?.configurado && (
                <div className="flex items-center justify-between p-4 bg-green-500/10 border border-green-500/20 rounded-lg">
                  <div className="flex items-center gap-3 text-green-500">
                    <ShieldCheck className="w-5 h-5" />
                    <div>
                      <p className="font-medium">Credenciais Configuradas</p>
                      <p className="text-sm opacity-80">Usuário ativo: {credenciais.usuario}</p>
                    </div>
                  </div>
                  <Button 
                    variant="outline" 
                    className="border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground"
                    onClick={() => limparCredenciais.mutate()}
                    disabled={limparCredenciais.isPending}
                  >
                    <Trash2 className="w-4 h-4 mr-2" />
                    Remover
                  </Button>
                </div>
              )}

              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="usuario"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Usuário (CPF/CNPJ ou Email)</FormLabel>
                          <FormControl>
                            <Input placeholder="Digite o usuário" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="senha"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Senha</FormLabel>
                          <FormControl>
                            <div className="relative">
                              <Input 
                                type={showPassword ? "text" : "password"} 
                                placeholder="Digite a senha" 
                                {...field} 
                              />
                              <button
                                type="button"
                                className="absolute right-3 top-2.5 text-muted-foreground hover:text-foreground"
                                onClick={() => setShowPassword(!showPassword)}
                              >
                                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                            </div>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="pt-4 flex justify-end">
                    <Button type="submit" disabled={salvarCredenciais.isPending}>
                      <Save className="w-4 h-4 mr-2" />
                      {credenciais?.configurado ? "Atualizar Credenciais" : "Salvar Credenciais"}
                    </Button>
                  </div>
                </form>
              </Form>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-primary" />
            Preferências do Robô
          </CardTitle>
          <CardDescription>
            Ajustes do comportamento do navegador durante a automação.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form className="space-y-4">
              <FormField
                control={form.control}
                name="headless"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4 bg-muted/20">
                    <div className="space-y-0.5">
                      <FormLabel className="text-base">Modo Invisível (Headless)</FormLabel>
                      <FormDescription>
                        Executa o navegador em segundo plano. Desative apenas para depuração visual.
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
