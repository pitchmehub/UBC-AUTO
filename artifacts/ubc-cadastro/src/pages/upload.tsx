import React, { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getListarDossiesQueryKey } from "@workspace/api-client-react";
import { UploadCloud, FileIcon, X, CheckCircle, AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";

type UploadStatus = "idle" | "uploading" | "success" | "error";

interface UploadedFile {
  file: File;
  status: UploadStatus;
  progress: number;
  result?: any;
  error?: string;
}

export default function Upload() {
  const [dragActive, setDragActive] = useState(false);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files.length > 0) {
      addFiles(Array.from(e.target.files));
    }
  };

  const addFiles = (newFiles: File[]) => {
    const zipFiles = newFiles.filter(file => file.name.endsWith('.zip'));
    
    if (zipFiles.length !== newFiles.length) {
      toast({
        title: "Aviso",
        description: "Apenas arquivos .zip são permitidos.",
        variant: "destructive"
      });
    }

    setFiles(prev => [
      ...prev,
      ...zipFiles.map(file => ({
        file,
        status: "idle" as UploadStatus,
        progress: 0
      }))
    ]);
  };

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleUpload = async () => {
    if (files.length === 0) return;

    setIsUploading(true);

    const formData = new FormData();
    files.forEach(f => {
      if (f.status === 'idle' || f.status === 'error') {
        formData.append("files", f.file);
      }
    });

    try {
      setFiles(prev => prev.map(f => ({ ...f, status: 'uploading' })));

      const response = await fetch('/api/dossies/upload', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        throw new Error('Falha no upload');
      }

      const results = await response.json();
      
      setFiles(prev => prev.map(f => {
        // Find matching result by original name logic if possible, or just mark all success
        return {
          ...f,
          status: 'success',
          progress: 100,
        };
      }));

      queryClient.invalidateQueries({ queryKey: getListarDossiesQueryKey() });

      toast({
        title: "Upload Concluído",
        description: `${files.length} arquivos enviados com sucesso.`
      });

    } catch (error: any) {
      setFiles(prev => prev.map(f => ({ 
        ...f, 
        status: f.status === 'uploading' ? 'error' : f.status,
        error: error.message
      })));
      
      toast({
        title: "Erro no Upload",
        description: error.message || "Ocorreu um erro inesperado",
        variant: "destructive"
      });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Upload de Dossiês</h1>
        <p className="text-muted-foreground mt-1">Envie os arquivos ZIP com os dossiês de obras para registro.</p>
      </div>

      <Card>
        <CardContent className="p-0">
          <div
            className={`
              relative border-2 border-dashed rounded-lg p-12 transition-all duration-200 ease-in-out
              flex flex-col items-center justify-center min-h-[300px]
              ${dragActive ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/50'}
              ${isUploading ? 'opacity-50 pointer-events-none' : ''}
            `}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".zip"
              onChange={handleChange}
              className="hidden"
            />
            
            <div className="p-4 bg-primary/10 rounded-full mb-4 text-primary">
              <UploadCloud className="w-10 h-10" />
            </div>
            <h3 className="text-xl font-semibold mb-2">Arraste os arquivos ZIP aqui</h3>
            <p className="text-muted-foreground mb-6">ou clique para selecionar do seu computador</p>
            
            <Button 
              onClick={() => inputRef.current?.click()}
              disabled={isUploading}
            >
              Selecionar Arquivos
            </Button>
          </div>
        </CardContent>
      </Card>

      {files.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">Arquivos Selecionados ({files.length})</h3>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setFiles([])} disabled={isUploading}>
                Limpar
              </Button>
              <Button onClick={handleUpload} disabled={isUploading || files.every(f => f.status === 'success')}>
                {isUploading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Processar Upload
              </Button>
            </div>
          </div>

          <div className="grid gap-3">
            <AnimatePresence>
              {files.map((fileObj, index) => (
                <motion.div
                  key={`${fileObj.file.name}-${index}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className={`
                    flex items-center justify-between p-4 rounded-lg border bg-card
                    ${fileObj.status === 'error' ? 'border-destructive' : 'border-border'}
                  `}
                >
                  <div className="flex items-center gap-4 overflow-hidden">
                    <div className="p-2 bg-muted rounded">
                      <FileIcon className="w-5 h-5 text-muted-foreground" />
                    </div>
                    <div className="truncate">
                      <p className="font-medium truncate" title={fileObj.file.name}>
                        {fileObj.file.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {(fileObj.file.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-4 shrink-0">
                    {fileObj.status === 'uploading' && (
                      <Loader2 className="w-5 h-5 text-primary animate-spin" />
                    )}
                    {fileObj.status === 'success' && (
                      <CheckCircle className="w-5 h-5 text-green-500" />
                    )}
                    {fileObj.status === 'error' && (
                      <AlertCircle className="w-5 h-5 text-destructive" title={fileObj.error} />
                    )}
                    
                    {fileObj.status !== 'uploading' && fileObj.status !== 'success' && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => removeFile(index)}
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          {files.some(f => f.status === 'success') && (
            <div className="mt-8 text-center">
              <Link href="/fila">
                <Button variant="default" size="lg" className="w-full max-w-md">
                  Ir para a Fila de Processamento
                </Button>
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
